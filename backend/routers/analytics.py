"""
Analytics Router — Dashboard, summaries, trend data, and AI Business Advisor.
"""

from datetime import date, timedelta
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from backend import database as db
from backend.services.ai_engine import get_business_advice
from backend.services.report_exporter import generate_report_file
from backend.services.security import get_current_shop_id, require_auth

router = APIRouter(prefix="/api/analytics", tags=["analytics"], dependencies=[Depends(require_auth)])


@router.get("/dashboard")
def dashboard():
    """
    Main dashboard data: today's revenue, expenses, profit,
    7-day revenue vs expenses, top items, dealer balances, and tailor stats.
    """
    today = date.today().isoformat()
    today_summary = db.get_today_sales_summary()
    today_expenses = db.get_today_expenses_total()
    weekly_series = db.get_weekly_sales_and_expenses()
    raw_top_items = db.get_top_items(limit=5)
    dealers = db.get_dealers()
    tailor_orders = db.get_tailor_orders()
    profile = db.get_business_profile()

    dealers_with_balance = [
        {"id": d["id"], "name": d["name"], "balance": d["balance"]}
        for d in dealers
        if d["balance"] != 0
    ]

    top_items = [
        {
            "name": item["item_name"],
            "item_name": item["item_name"],
            "quantity": item["total_qty"],
            "unit": item["unit"],
            "revenue": item["total_revenue"],
        }
        for item in raw_top_items
    ]

    pending_orders = [o for o in tailor_orders if o["status"] == "pending"]
    due_today = [o for o in pending_orders if o.get("delivery_date") == today]
    total_receivable = sum(d["balance"] for d in dealers if d["balance"] > 0)

    return {
        "date": today,
        "business_type": profile.get("business_type", "general"),
        "today": {
            "revenue": today_summary["total_revenue"],
            "sales_count": today_summary["total_sales"],
            "expenses": today_expenses,
            "profit": today_summary["total_revenue"] - today_expenses,
        },
        "weekly_revenue": weekly_series,
        "weekly_trend": weekly_series,
        "top_items": top_items,
        "dealer_balances": dealers_with_balance,
        "dealers": {
            "with_balance": dealers_with_balance,
            "total_receivable": total_receivable,
            "count": len(dealers_with_balance),
        },
        "tailor": {
            "pending_count": len(pending_orders),
            "due_today_count": len(due_today),
            "balance_receivable": sum(o["balance_due"] for o in tailor_orders if o["status"] != "delivered"),
        },
    }


@router.get("/advisor")
async def business_advisor(
    language: str = Query("ta", description="Language code for spoken advice"),
):
    """Generate personalized spoken business growth advice based on real store metrics."""
    dash = dashboard()
    advice = await get_business_advice(
        financial_data={
            "today": dash["today"],
            "weekly_series": dash["weekly_revenue"],
            "top_items": dash["top_items"],
            "dealer_balances": dash["dealer_balances"],
            "tailor": dash["tailor"],
        },
        language=language,
        business_type=dash["business_type"],
    )
    return {"advice": advice, "language": language}


@router.get("/briefing")
def daily_briefing(
    language: str = Query("ta", description="Language code for proactive briefing"),
):
    """Proactive morning/closing companion briefing based on live DB state."""
    dash = dashboard()
    today_rev = dash["today"]["revenue"]
    today_exp = dash["today"]["expenses"]
    today_profit = dash["today"]["profit"]
    pending_tailor = dash["tailor"]["pending_count"]
    due_today = dash["tailor"]["due_today_count"]
    unpaid_dealers = [d for d in dash["dealer_balances"] if d["balance"] > 0]
    top_dealer = unpaid_dealers[0] if unpaid_dealers else None

    if language == "ta":
        parts = [f"வணக்கம்! இன்று இதுவரை விற்பனை ₹{today_rev:,.0f}, லாபம் ₹{today_profit:,.0f}."]
        if pending_tailor > 0:
            parts.append(f"{pending_tailor} தையல் ஆர்டர்கள் நிலுவையில் உள்ளன ({due_today} இன்று டெலிவரி).")
        if top_dealer:
            parts.append(f"{top_dealer['name']} கணக்கில் ₹{top_dealer['balance']:,.0f} பாக்கி உள்ளது.")
        if today_rev == 0 and pending_tailor == 0 and not top_dealer:
            parts.append("இன்றைய முதல் விற்பனை அல்லது தையல் அளவைப் பேசிப் பதிவு செய்யுங்கள்!")
        message = " ".join(parts)
    elif language == "hi":
        parts = [f"नमस्ते! आज अब तक बिक्री ₹{today_rev:,.0f} और मुनाफा ₹{today_profit:,.0f} है।"]
        if pending_tailor > 0:
            parts.append(f"{pending_tailor} सिलाई ऑर्डर बाकी हैं।")
        if top_dealer:
            parts.append(f"{top_dealer['name']} का ₹{top_dealer['balance']:,.0f} बकाया है।")
        message = " ".join(parts)
    else:
        parts = [f"Good day! Today's revenue is ₹{today_rev:,.0f} with net profit ₹{today_profit:,.0f}."]
        if pending_tailor > 0:
            parts.append(f"You have {pending_tailor} pending tailor orders ({due_today} due today).")
        if top_dealer:
            parts.append(f"{top_dealer['name']} has ₹{top_dealer['balance']:,.0f} pending balance.")
        message = " ".join(parts)

    return {
        "briefing": message,
        "language": language,
        "stats": {
            "revenue": today_rev,
            "expenses": today_exp,
            "profit": today_profit,
            "pending_tailor": pending_tailor,
            "due_today": due_today,
            "unpaid_dealers": len(unpaid_dealers),
        },
    }


@router.get("/summary")
def period_summary(
    period: str = Query("daily", description="Period type: daily, weekly, monthly"),
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
):
    """Detailed summary for a time period."""
    today = date.today()
    if not end_date:
        end_date = today.isoformat()
    if not start_date:
        if period == "daily":
            start_date = today.isoformat()
        elif period == "weekly":
            start_date = (today - timedelta(days=6)).isoformat()
        elif period == "monthly":
            start_date = today.replace(day=1).isoformat()
        else:
            start_date = today.isoformat()

    summary = db.get_period_summary(start_date, end_date)
    sales = db.get_sales(start_date=start_date, end_date=end_date)
    item_totals: dict[str, dict] = {}
    for s in sales:
        key = s["item_name"]
        if key not in item_totals:
            item_totals[key] = {"item_name": key, "quantity": 0, "revenue": 0, "count": 0}
        item_totals[key]["quantity"] += s["quantity"]
        item_totals[key]["revenue"] += s["total_price"]
        item_totals[key]["count"] += 1

    summary["top_items"] = sorted(item_totals.values(), key=lambda x: x["revenue"], reverse=True)[:10]
    summary["period_type"] = period
    return summary


@router.get("/trends")
def revenue_trends(days: int = Query(30, description="Number of days to look back")):
    """Revenue trends over time (default: last 30 days)."""
    trends = db.get_revenue_trends(days=days)
    today = date.today()
    day_map = {t["day"]: t["revenue"] for t in trends}
    filled: list[dict] = []
    for i in range(days - 1, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        filled.append({"day": d, "revenue": day_map.get(d, 0)})
    total = sum(d["revenue"] for d in filled)
    return {
        "days": days,
        "trends": filled,
        "total_revenue": total,
        "average_daily": round(total / days, 2) if days > 0 else 0,
    }


@router.get("/export")
def export_report(
    format: Literal["pdf", "xlsx", "excel", "csv", "json", "html", "txt"] = Query(
        "pdf", description="Export file format: pdf, xlsx, csv, json, html, txt"
    ),
    period: Literal["daily", "weekly", "monthly", "all"] = Query(
        "all", description="Time period filter"
    ),
    scope: Literal["all", "sales", "expenses", "dealers", "tailor"] = Query(
        "all", description="Ledger scope to export"
    ),
    start_date: Optional[str] = Query(None, description="Optional start date YYYY-MM-DD"),
    end_date: Optional[str] = Query(None, description="Optional end date YYYY-MM-DD"),
):
    """Download the active shop's financial & trade data anytime in any requested format."""
    try:
        content, media_type, filename = generate_report_file(
            shop_id=get_current_shop_id(),
            fmt=format,
            period=period,
            scope=scope,
            start_date=start_date,
            end_date=end_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
