"""
Voice Processing Router — Primary voice & NLU endpoint for Kanakku AI.

Supports:
- Text and raw audio uploads (transcribed via Wispr Flow)
- Multi-intent execution (e.g., sale + expense in one sentence)
- Tailor measurement recording & voice recall
- Targeted slot-filling & outlier confirmation
- Voice Undo / Amount Correction
- Two-way Tourist Mode translation
"""

from collections import defaultdict
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile
from pydantic import BaseModel, Field

from backend import database as db
from backend.services.ai_engine import (
    auto_detect_and_translate,
    get_business_advice,
    process_voice_input,
    scan_dealer_bill,
    transcribe_audio_with_gemini,
    translate_text,
)
from backend.services.security import get_current_shop_id, require_auth, sanitize_text, validate_upload_bytes
from backend.services.tts_service import synthesize_speech
from backend.services.wispr_flow import transcribe_audio_bytes

router = APIRouter(prefix="/api/voice", tags=["voice"], dependencies=[Depends(require_auth)])

# Per-shop undo stack of recent DB mutations for voice undo / correction
_RECENT_MUTATIONS: dict[int, list[dict]] = defaultdict(list)


class TextInput(BaseModel):
    text: str = Field(..., max_length=2000)
    language: str = Field("ta", max_length=10)
    business_type: Optional[str] = Field(None, max_length=30)
    pending_slot_context: Optional[dict] = None


class TranslateInput(BaseModel):
    text: str = Field(..., min_length=1, max_length=2000)
    source_language: Optional[str] = Field(None, max_length=10)
    target_language: Optional[str] = Field(None, max_length=10)
    source_lang: Optional[str] = Field(None, max_length=10)
    target_lang: Optional[str] = Field(None, max_length=10)


class TTSInput(BaseModel):
    text: str = Field(..., min_length=1, max_length=1500)
    language: str = Field("ta", max_length=10)


def _build_financial_context() -> dict:
    """Build a snapshot of current shop data for Gemini."""
    today = date.today().isoformat()
    today_summary = db.get_today_sales_summary()
    today_expenses = db.get_today_expenses_total()
    dealers = db.get_dealers()
    recent_sales = db.get_sales(sale_date=today)
    tailor_orders = db.get_tailor_orders(status="pending")

    return {
        "today_date": today,
        "today_sales_count": today_summary["total_sales"],
        "today_sales_total": today_summary["total_revenue"],
        "today_top_items": today_summary["items"][:5],
        "today_expenses": today_expenses,
        "today_profit": today_summary["total_revenue"] - today_expenses,
        "dealers_with_balance": [
            {"name": d["name"], "balance": d["balance"]}
            for d in dealers
            if d["balance"] != 0
        ],
        "recent_sales": [
            {"id": s["id"], "item": s["item_name"], "qty": s["quantity"], "total": s["total_price"]}
            for s in recent_sales[:8]
        ],
        "pending_tailor_orders": [
            {
                "id": o["id"],
                "customer": o["customer_name"],
                "garment": o["garment_type"],
                "balance_due": o["balance_due"],
                "delivery_date": o["delivery_date"],
            }
            for o in tailor_orders[:8]
        ],
    }


def _to_float(val, default: float = 0.0) -> float:
    try:
        return float(val) if val is not None else default
    except (TypeError, ValueError):
        return default


async def _execute_single_action(intent: str, entities: dict, language: str) -> tuple[Optional[dict], Optional[dict]]:
    """
    Execute one parsed intent against SQLite.
    Returns (action_result, structured_card_for_chat).
    """
    if intent == "record_sale":
        item_name = str(entities.get("item_name") or "Item")
        quantity = _to_float(entities.get("quantity"), 1.0) or 1.0
        unit = str(entities.get("unit") or "piece")
        unit_price = _to_float(entities.get("unit_price"), 0.0)
        total_price = _to_float(entities.get("total_price"), 0.0)
        payment_mode = str(entities.get("payment_mode") or "cash").lower()
        if payment_mode not in ("cash", "upi", "credit"):
            payment_mode = "cash"
        customer_name = entities.get("customer_name")

        if total_price and not unit_price and quantity:
            unit_price = round(total_price / quantity, 2)
        elif unit_price and not total_price and quantity:
            total_price = round(unit_price * quantity, 2)

        shop_stack = _RECENT_MUTATIONS[get_current_shop_id()]
        sale = db.create_sale(
            item_name=item_name,
            quantity=quantity,
            unit=unit,
            unit_price=unit_price,
            total_price=total_price,
            payment_mode=payment_mode,
            customer_name=customer_name,
            language=language,
        )
        shop_stack.append({"type": "sale", "id": sale["id"]})
        card = {
            "type": "sale_recorded",
            "id": sale["id"],
            "item": sale["item_name"],
            "quantity": f"{sale['quantity']:g} {sale['unit']}",
            "amount": sale["total_price"],
            "payment_mode": sale["payment_mode"],
            "dealer": sale.get("customer_name"),
        }
        return {"action": "sale_created", "sale": sale}, card

    if intent == "record_expense":
        category = str(entities.get("category") or "misc").lower()
        if category == "supplies":
            category = "stock"
        if category not in ("rent", "electricity", "stock", "transport", "salary", "maintenance", "misc"):
            category = "misc"
        amount = _to_float(entities.get("amount"), 0.0)
        description = str(entities.get("description") or "")
        expense = db.create_expense(category=category, amount=amount, description=description)
        _RECENT_MUTATIONS[get_current_shop_id()].append({"type": "expense", "id": expense["id"]})
        card = {
            "type": "expense_recorded",
            "id": expense["id"],
            "category": expense["category"],
            "amount": expense["amount"],
            "description": expense["description"],
        }
        return {"action": "expense_created", "expense": expense}, card

    if intent == "tailor_order":
        customer_name = str(entities.get("customer_name") or "Customer")
        garment_type = str(entities.get("garment_type") or "shirt").lower()
        measurements = entities.get("measurements") or {}
        if not isinstance(measurements, dict):
            measurements = {}
        total_charge = _to_float(entities.get("total_charge") or entities.get("amount"), 0.0)
        advance_paid = _to_float(entities.get("advance_paid"), 0.0)
        delivery_date = entities.get("delivery_date")
        notes = entities.get("notes")

        order = db.create_tailor_order(
            customer_name=customer_name,
            garment_type=garment_type,
            measurements=measurements,
            total_charge=total_charge,
            advance_paid=advance_paid,
            delivery_date=delivery_date,
            notes=notes,
        )
        linked_sale_id = None
        if advance_paid > 0:
            adv_sale = db.create_sale(
                item_name=f"{customer_name} - {garment_type} advance",
                quantity=1,
                unit="order",
                unit_price=advance_paid,
                total_price=advance_paid,
                payment_mode="cash",
                customer_name=customer_name,
                language=language,
            )
            linked_sale_id = adv_sale["id"]

        _RECENT_MUTATIONS[get_current_shop_id()].append({"type": "tailor_order", "id": order["id"], "linked_sale_id": linked_sale_id})

        card = {
            "type": "tailor_order_created",
            "id": order["id"],
            "customer_name": order["customer_name"],
            "garment_type": order["garment_type"],
            "measurements": order["measurements"],
            "total_charge": order["total_charge"],
            "advance_paid": order["advance_paid"],
            "balance_due": order["balance_due"],
            "delivery_date": order["delivery_date"],
        }
        return {"action": "tailor_order_created", "order": order}, card

    if intent == "tailor_recall":
        customer_name = str(entities.get("customer_name") or "")
        garment_type = entities.get("garment_type")
        orders = (
            db.search_tailor_measurements(customer_name, garment_type)
            if customer_name
            else db.get_tailor_orders(status="pending")[:3]
        )
        if not orders:
            return {"action": "tailor_not_found", "customer_name": customer_name}, None
        latest = orders[0]
        card = {
            "type": "tailor_recall",
            "id": latest["id"],
            "customer_name": latest["customer_name"],
            "garment_type": latest["garment_type"],
            "measurements": latest["measurements"],
            "balance_due": latest["balance_due"],
            "delivery_date": latest["delivery_date"],
            "status": latest["status"],
        }
        return {"action": "tailor_recalled", "orders": orders}, card

    if intent in ("dealer_credit", "dealer_payment"):
        dealer_name = str(entities.get("dealer_name") or entities.get("customer_name") or "").strip()
        amount = _to_float(entities.get("amount"), 0.0)
        description = str(entities.get("description") or "")
        if not dealer_name:
            return {"action": "error", "message": "Dealer name not found"}, None

        dealer = db.get_dealer_by_name(dealer_name)
        if not dealer:
            dealer = db.create_dealer(name=dealer_name)

        txn_type = "credit" if intent == "dealer_credit" else "payment"
        updated_dealer = db.add_dealer_transaction(
            dealer_id=dealer["id"],
            amount=amount,
            transaction_type=txn_type,
            description=description,
        )
        card = {
            "type": "balance_info",
            "dealer": updated_dealer["name"],
            "balance": updated_dealer["balance"],
            "amount": amount,
            "txn_type": txn_type,
        }
        return {"action": f"dealer_{txn_type}_recorded", "dealer": updated_dealer}, card

    if intent == "check_balance":
        dealer_name = str(entities.get("dealer_name") or entities.get("customer_name") or "").strip()
        if dealer_name:
            dealer = db.get_dealer_by_name(dealer_name)
            if dealer:
                card = {
                    "type": "balance_info",
                    "dealer": dealer["name"],
                    "balance": dealer["balance"],
                }
                return {"action": "balance_checked", "dealer": dealer}, card
            return {"action": "dealer_not_found", "dealer_name": dealer_name}, None

        dealers = db.get_dealers()
        unpaid = [{"name": d["name"], "balance": d["balance"]} for d in dealers if d["balance"] != 0]
        card = {
            "type": "all_balances",
            "dealers": unpaid[:5],
        }
        return {"action": "all_balances", "dealers": unpaid}, card

    if intent == "daily_summary":
        summary = db.get_today_sales_summary()
        expenses = db.get_today_expenses_total()
        profit = summary["total_revenue"] - expenses
        card = {
            "type": "summary",
            "revenue": summary["total_revenue"],
            "expenses": expenses,
            "profit": profit,
            "sales_count": summary["total_sales"],
        }
        return {"action": "daily_summary", "summary": card}, card

    if intent == "business_setup":
        shop_name = entities.get("shop_name")
        b_type = entities.get("business_type")
        if b_type not in ("tailor", "kirana", "tea_stall", "general"):
            b_type = None
        updated = db.update_business_profile(shop_name=shop_name, business_type=b_type)
        card = {
            "type": "profile_updated",
            "shop_name": updated["shop_name"],
            "business_type": updated["business_type"],
        }
        return {"action": "profile_updated", "profile": updated}, card

    if intent == "undo_last":
        shop_stack = _RECENT_MUTATIONS[get_current_shop_id()]
        if not shop_stack:
            return {"action": "nothing_to_undo"}, None
        last = shop_stack.pop()
        if last["type"] == "sale":
            db.delete_sale(last["id"])
        elif last["type"] == "expense":
            db.delete_expense(last["id"])
        elif last["type"] == "tailor_order":
            db.delete_tailor_order(last["id"])
            if last.get("linked_sale_id"):
                db.delete_sale(last["linked_sale_id"])
        card = {"type": "undone", "undone_type": last["type"]}
        return {"action": "undone", "undone": last}, card

    if intent == "correct_last":
        shop_stack = _RECENT_MUTATIONS[get_current_shop_id()]
        new_amount = _to_float(entities.get("new_amount") or entities.get("amount"), 0.0)
        if not shop_stack or new_amount <= 0:
            return {"action": "nothing_to_correct"}, None
        last = shop_stack[-1]
        if last["type"] == "sale":
            updated = db.update_sale_amount(last["id"], new_amount)
            return {"action": "sale_corrected", "sale": updated}, {
                "type": "sale_recorded",
                "id": updated["id"],
                "item": updated["item_name"],
                "quantity": f"{updated['quantity']:g} {updated['unit']}",
                "amount": updated["total_price"],
            }
        if last["type"] == "expense":
            updated = db.update_expense_amount(last["id"], new_amount)
            return {"action": "expense_corrected", "expense": updated}, {
                "type": "expense_recorded",
                "id": updated["id"],
                "category": updated["category"],
                "amount": updated["amount"],
            }

    if intent == "navigate_page":
        target_page = str(entities.get("target_page") or "chat").lower()
        export_format = entities.get("export_format")
        nav_obj = {"target_page": target_page}
        if export_format:
            nav_obj["export_format"] = str(export_format).lower()
        card = {"type": "navigate", **nav_obj}
        return {"action": "navigate", **nav_obj}, card

    return None, None


def _intent_to_recording_category(intent: str) -> str:
    if intent in ("record_sale", "correct_last"):
        return "sales"
    if intent in ("tailor_order", "tailor_recall"):
        return "tailor"
    if intent in ("dealer_credit", "dealer_payment", "check_balance"):
        return "dealers"
    if intent == "record_expense":
        return "expenses"
    if intent in ("daily_summary", "get_advice"):
        return "summary"
    if intent == "navigate_page":
        return "navigation"
    return "general"


async def _run_voice_pipeline(
    text: str,
    language: str,
    business_type: Optional[str] = None,
    pending_slot_context: Optional[dict] = None,
) -> dict:
    """Shared pipeline for text and Wispr-Flow-transcribed audio."""
    profile = db.get_business_profile()
    active_business_type = business_type or profile.get("business_type", "general")
    financial_context = _build_financial_context()

    ai_result = await process_voice_input(
        text=text,
        language=language,
        financial_context=financial_context,
        business_type=active_business_type,
        pending_slot_context=pending_slot_context,
    )

    actions = ai_result.get("actions") or []
    missing_slots = ai_result.get("missing_slots") or []
    needs_confirmation = bool(ai_result.get("needs_confirmation", False))
    is_noisy = bool(ai_result.get("is_noisy_or_unclear", False))
    response_text = ai_result.get("response_text", "")
    response_language = ai_result.get("response_language", language)

    primary_intent = actions[0].get("intent", "general_chat") if actions else "general_chat"

    # Handle business advisor intent directly with full data
    if primary_intent == "get_advice" and not missing_slots:
        advice_data = {
            "today": {
                "revenue": financial_context["today_sales_total"],
                "expenses": financial_context["today_expenses"],
                "profit": financial_context["today_profit"],
            },
            "weekly_series": db.get_weekly_sales_and_expenses(),
            "top_items": db.get_top_items(limit=5),
            "dealers_with_balance": financial_context["dealers_with_balance"],
            "pending_tailor_orders": financial_context["pending_tailor_orders"],
        }
        response_text = await get_business_advice(advice_data, language, active_business_type)

    structured_cards: list[dict] = []
    action_results: list[dict] = []
    next_pending_context: Optional[dict] = None

    if missing_slots or needs_confirmation or is_noisy:
        # Do NOT write incomplete or suspicious data to SQLite
        first_action = actions[0] if actions else {"intent": primary_intent, "entities": {}}
        next_pending_context = {
            "intent": first_action.get("intent"),
            "entities": first_action.get("entities", {}),
            "missing_slots": missing_slots,
            "needs_confirmation": needs_confirmation,
            "original_text": text,
        }
        if missing_slots or needs_confirmation:
            structured_cards.append({
                "type": "needs_detail",
                "missing_slots": missing_slots,
                "needs_confirmation": needs_confirmation,
                "draft": first_action.get("entities", {}),
            })
    else:
        for act in actions:
            act_res, card = await _execute_single_action(
                act.get("intent", "general_chat"),
                act.get("entities", {}),
                language,
            )
            if act_res:
                action_results.append(act_res)
            if card:
                structured_cards.append(card)

    primary_card = structured_cards[0] if structured_cards else None

    db.add_chat_message(role="user", message=text, language=language, intent=primary_intent)
    db.add_chat_message(
        role="assistant",
        message=response_text,
        language=response_language,
        intent=primary_intent,
        metadata=primary_card,
    )

    nav_card = next((c for c in structured_cards if c.get("type") == "navigate"), None)

    return {
        "transcribed_text": text,
        "intent": primary_intent,
        "actions": actions,
        "entities": actions[0].get("entities", {}) if actions else {},
        "missing_slots": missing_slots,
        "needs_confirmation": needs_confirmation,
        "is_noisy_or_unclear": is_noisy,
        "pending_slot_context": next_pending_context,
        "response_text": response_text,
        "response": response_text,
        "response_language": response_language,
        "structured_data": primary_card,
        "structured_cards": structured_cards,
        "navigation": nav_card,
        "action_result": action_results[0] if len(action_results) == 1 else (action_results or None),
        "business_type": db.get_business_profile().get("business_type", active_business_type),
        "model_used": ai_result.get("model_used"),
    }


@router.post("/process")
async def process_voice(input_data: TextInput):
    """Process text input (from Web Speech API or typed input) through Kanakku AI."""
    text = sanitize_text(input_data.text, 2000)
    if not text:
        return {
            "error": "No text provided",
            "is_noisy_or_unclear": True,
            "response_text": "மன்னிக்கவும், குரல் கேட்கவில்லை. மீண்டும் சொல்லுங்க."
            if input_data.language == "ta"
            else "Sorry, I didn't hear anything. Please try again.",
            "response": "மன்னிக்கவும், குரல் கேட்கவில்லை. மீண்டும் சொல்லுங்க."
            if input_data.language == "ta"
            else "Sorry, I didn't hear anything. Please try again.",
        }
    return await _run_voice_pipeline(
        text=text,
        language=input_data.language,
        business_type=input_data.business_type,
        pending_slot_context=input_data.pending_slot_context,
    )


@router.post("/process-audio")
async def process_audio(
    audio: UploadFile = File(...),
    language: str = Form("ta"),
    business_type: Optional[str] = Form(None),
    fallback_text: Optional[str] = Form(None),
):
    """
    Accept a recorded audio clip, transcribe via Wispr Flow API,
    and process through Kanakku AI. Uses browser fallback_text only if
    Wispr Flow key is not set or unavailable.
    """
    audio_bytes = await audio.read()
    mime = audio.content_type or "audio/webm"
    validate_upload_bytes(audio_bytes, mime, ("audio/", "video/webm", "application/octet-stream"))

    wispr_res = await transcribe_audio_bytes(audio_bytes, language=language, mime_type=mime)
    transcribed_text = (wispr_res.get("text") or "").strip()
    stt_source = wispr_res.get("source", "wispr_flow")

    if not transcribed_text:
        gem_res = await transcribe_audio_with_gemini(audio_bytes, language=language, mime_type=mime)
        gem_text = (gem_res.get("text") or "").strip()
        if gem_text:
            transcribed_text = gem_text
            stt_source = gem_res.get("source", "gemini_audio")

    if not transcribed_text and fallback_text and fallback_text.strip():
        transcribed_text = fallback_text.strip()
        stt_source = "web_speech_fallback"

    if not transcribed_text:
        msg = (
            "மன்னிக்கவும், சத்தம் அதிகமா இருக்கு. மைக் பக்கத்துல கொஞ்சம் தெளிவா சொல்லுங்க."
            if language == "ta"
            else "Sorry, too much background noise. Please speak clearly closer to the mic."
        )
        return {
            "error": "transcription_failed",
            "is_noisy_or_unclear": True,
            "stt_source": stt_source,
            "response_text": msg,
            "response": msg,
            "response_language": language,
        }

    result = await _run_voice_pipeline(
        text=transcribed_text,
        language=language,
        business_type=business_type,
    )
    result["stt_source"] = stt_source

    # Save encrypted, shop-isolated & category-separated voice recording cleanly
    try:
        saved_rec = db.save_voice_recording(
            category=_intent_to_recording_category(result.get("intent", "general")),
            language=language,
            stt_source=stt_source,
            transcript=transcribed_text,
            ai_reply=result.get("response_text", ""),
            audio_bytes=audio_bytes,
            mime_type=mime,
        )
        result["recording_id"] = saved_rec.get("id")
    except Exception as exc:
        print(f"[Recordings] Save warning: {exc}")

    return result


@router.post("/translate")
async def translate_voice(input_data: TranslateInput):
    """Translate text between supported languages (with optional auto-detection) for Tourist Mode."""
    src = input_data.source_language or input_data.source_lang or "auto"
    tgt = input_data.target_language or input_data.target_lang or "ta"
    result = await auto_detect_and_translate(
        text=input_data.text,
        source_lang=src,
        target_lang=tgt,
    )
    return result


@router.post("/tourist-translate")
async def tourist_translate_audio(
    audio: Optional[UploadFile] = File(None),
    text: Optional[str] = Form(None),
    fallback_text: Optional[str] = Form(None),
    source_language: str = Form("auto"),
    target_language: str = Form("ta"),
):
    """
    Auto-detect tourist or shopkeeper spoken language (via Wispr Flow + Gemini)
    and translate into target_language for text display and neural speech playback.
    """
    audio_bytes = await audio.read() if audio else None
    mime = (audio.content_type if audio else None) or "audio/webm"
    if audio_bytes:
        validate_upload_bytes(audio_bytes, mime, ("audio/", "video/webm", "application/octet-stream"))

    transcribed = (text or "").strip()
    stt_source = "text"

    if not transcribed and audio_bytes and len(audio_bytes) >= 512:
        wispr_res = await transcribe_audio_bytes(audio_bytes, language=source_language, mime_type=mime)
        wispr_text = (wispr_res.get("text") or "").strip()
        if wispr_text:
            transcribed = wispr_text
            stt_source = "wispr_flow"
        elif fallback_text and fallback_text.strip():
            transcribed = fallback_text.strip()
            stt_source = "web_speech_fallback"

    if not transcribed and not (audio_bytes and len(audio_bytes) >= 512):
        return {
            "error": "no_speech",
            "original_text": "",
            "translated_text": "",
            "detected_language": source_language,
            "detected_language_name": "Unknown",
            "target_language": target_language,
        }

    result = await auto_detect_and_translate(
        text=transcribed or None,
        audio_bytes=audio_bytes if not transcribed else None,
        mime_type=mime,
        source_lang=source_language,
        target_lang=target_language,
    )
    result["stt_source"] = stt_source

    if audio_bytes and len(audio_bytes) >= 512:
        try:
            db.save_voice_recording(
                category="translator",
                language=result.get("detected_language") or source_language,
                stt_source=stt_source,
                transcript=result.get("original_text") or transcribed,
                ai_reply=result.get("translated_text") or "",
                audio_bytes=audio_bytes,
                mime_type=mime,
            )
        except Exception as exc:
            print(f"[Recordings] Translator save warning: {exc}")

    return result


@router.post("/tts")
async def text_to_speech(input_data: TTSInput):
    """Synthesize warm neural speech (MP3) for Tamil, Hindi, and Tourist languages."""
    try:
        audio_bytes = await synthesize_speech(input_data.text, input_data.language)
        if not audio_bytes:
            return Response(status_code=204)
        return Response(content=audio_bytes, media_type="audio/mpeg")
    except Exception as exc:
        print(f"[TTS] Error: {exc}")
        return Response(status_code=204)


@router.post("/scan-bill")
async def scan_bill(
    image: UploadFile = File(...),
    language: str = Form("ta"),
):
    """Scan a wholesale dealer bill image via Gemini Vision and log stock + dealer credit."""
    image_bytes = await image.read()
    mime = image.content_type or "image/jpeg"
    validate_upload_bytes(image_bytes, mime, ("image/",))
    parsed = await scan_dealer_bill(image_bytes, mime_type=mime, language=language)

    total = _to_float(parsed.get("total_amount"), 0.0)
    paid = _to_float(parsed.get("paid_amount"), 0.0)
    dealer_name = str(parsed.get("dealer_name") or "Supplier").strip()
    items_summary = str(parsed.get("items_summary") or "Wholesale bill")

    card = None
    if total > 0:
        db.create_expense(category="stock", amount=total, description=f"{dealer_name}: {items_summary}")
        dealer = db.get_dealer_by_name(dealer_name) or db.create_dealer(name=dealer_name)
        db.add_dealer_transaction(dealer["id"], amount=total, transaction_type="credit", description=items_summary)
        if paid > 0:
            dealer = db.add_dealer_transaction(dealer["id"], amount=paid, transaction_type="payment", description="Paid on bill")
        else:
            dealer = db.get_dealer_by_id(dealer["id"])
        card = {
            "type": "bill_scanned",
            "dealer": dealer["name"],
            "total_amount": total,
            "paid_amount": paid,
            "balance": dealer["balance"],
            "items_summary": items_summary,
        }

    resp_text = parsed.get("response_text") or (
        f"{dealer_name} பில் ₹{total:g} பதிவு செய்யப்பட்டது!" if total > 0 else "பில் படிக்க முடியவில்லை."
    )
    db.add_chat_message(role="user", message=f"📷 Scanned Bill ({dealer_name})", language=language, intent="scan_bill")
    db.add_chat_message(role="assistant", message=resp_text, language=language, intent="scan_bill", metadata=card)

    return {
        "response_text": resp_text,
        "response": resp_text,
        "response_language": language,
        "structured_data": card,
        "structured_cards": [card] if card else [],
        "model_used": parsed.get("model_used"),
    }
