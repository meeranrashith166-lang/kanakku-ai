"""
Kanakku AI Multi-Format Report Exporter
Generates clean, shop-scoped business reports in PDF, Excel (.xlsx), CSV, JSON,
Printable HTML, and Text (.txt) using Python standard library only (0 external CVEs).
"""

import csv
import html
import io
import json
import zipfile
from datetime import date, datetime, timedelta
from typing import Optional

from backend import database as db

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _xml_escape(value: object) -> str:
    """Escape XML special chars using stdlib html.escape without importing xml.sax."""
    return html.escape("" if value is None else str(value), quote=True)


def _safe_spreadsheet_str(value: object) -> str:
    """Neutralize spreadsheet formula injection (CSV/XLSX) on untrusted text cells."""
    s = "" if value is None else str(value)
    if s and s[0] in _FORMULA_PREFIXES:
        return "'" + s
    return s


def _filter_by_dates(rows: list[dict], start_date: Optional[str], end_date: Optional[str]) -> list[dict]:
    """Filter DB rows by YYYY-MM-DD bounds using the created_at date prefix."""
    if not start_date and not end_date:
        return rows
    out = []
    for r in rows:
        day = str(r.get("created_at") or "")[:10]
        if start_date and day < start_date:
            continue
        if end_date and day > end_date:
            continue
        out.append(r)
    return out


def _resolve_date_range(
    period: str,
    start_date: Optional[str],
    end_date: Optional[str],
) -> tuple[Optional[str], Optional[str], str]:
    today = date.today()
    if start_date or end_date:
        label = f"{start_date or 'Start'} to {end_date or today.isoformat()}"
        return start_date, end_date, label
    p = (period or "all").lower()
    if p == "daily":
        iso = today.isoformat()
        return iso, iso, f"Daily ({iso})"
    if p == "weekly":
        s = (today - timedelta(days=6)).isoformat()
        e = today.isoformat()
        return s, e, f"Weekly ({s} to {e})"
    if p == "monthly":
        s = today.replace(day=1).isoformat()
        e = today.isoformat()
        return s, e, f"Monthly ({s} to {e})"
    return None, None, "All Time"


def collect_report_data(
    shop_id: int,
    period: str = "all",
    scope: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> dict:
    """Gather sanitized, shop-scoped financial and operational data for reporting."""
    s_date, e_date, period_label = _resolve_date_range(period, start_date, end_date)
    profile = db.get_business_profile(shop_id=shop_id)

    include_all = scope == "all"
    sales = (
        db.get_sales(start_date=s_date, end_date=e_date, shop_id=shop_id)
        if (include_all or scope == "sales")
        else []
    )
    expenses = (
        _filter_by_dates(db.get_expenses(shop_id=shop_id), s_date, e_date)
        if (include_all or scope == "expenses")
        else []
    )
    dealers = db.get_dealers(shop_id=shop_id) if (include_all or scope == "dealers") else []
    tailor_orders = (
        _filter_by_dates(db.get_tailor_orders(shop_id=shop_id), s_date, e_date)
        if (include_all or scope == "tailor")
        else []
    )

    total_revenue = round(sum(float(s.get("total_price") or 0) for s in sales), 2)
    total_expenses = round(sum(float(e.get("amount") or 0) for e in expenses), 2)
    net_profit = round(total_revenue - total_expenses, 2)
    dealer_due = round(sum(float(d.get("balance") or 0) for d in dealers if float(d.get("balance") or 0) > 0), 2)
    tailor_due = round(
        sum(float(o.get("balance_due") or 0) for o in tailor_orders if o.get("status") != "delivered"),
        2,
    )

    return {
        "generated_at": datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC"),
        "period": period,
        "period_label": period_label,
        "scope": scope,
        "shop": {
            "shop_name": profile.get("shop_name", "Kanakku AI Store"),
            "owner_name": profile.get("owner_name", ""),
            "business_type": profile.get("business_type", "general"),
            "primary_language": profile.get("primary_language", "ta"),
            "mobile_number": profile.get("mobile_number", ""),
            "upi_id": profile.get("upi_id", ""),
        },
        "summary": {
            "sales_count": len(sales),
            "total_revenue": total_revenue,
            "expenses_count": len(expenses),
            "total_expenses": total_expenses,
            "net_profit": net_profit,
            "dealers_count": len(dealers),
            "dealer_balance_due": dealer_due,
            "tailor_orders_count": len(tailor_orders),
            "tailor_balance_receivable": tailor_due,
        },
        "sales": sales,
        "expenses": expenses,
        "dealers": dealers,
        "tailor_orders": tailor_orders,
    }


# ---------------------------------------------------------------------------
# CSV & XLSX Builders
# ---------------------------------------------------------------------------

def _build_sections(report: dict) -> list[tuple[str, list[list[object]]]]:
    s = report["summary"]
    shop = report["shop"]
    sections: list[tuple[str, list[list[object]]]] = [
        (
            "Summary",
            [
                ["Report", "Kanakku AI Financial Statement"],
                ["Shop Name", shop["shop_name"]],
                ["Owner", shop["owner_name"] or "-"],
                ["Business Type", shop["business_type"]],
                ["Period", report["period_label"]],
                ["Scope", report["scope"]],
                ["Generated At", report["generated_at"]],
                [],
                ["Metric", "Value"],
                ["Total Revenue (INR)", s["total_revenue"]],
                ["Total Expenses (INR)", s["total_expenses"]],
                ["Net Profit (INR)", s["net_profit"]],
                ["Sales Count", s["sales_count"]],
                ["Expenses Count", s["expenses_count"]],
                ["Dealer Balance Due (INR)", s["dealer_balance_due"]],
                ["Pending Tailor Receivable (INR)", s["tailor_balance_receivable"]],
            ],
        )
    ]

    if report["scope"] in ("all", "sales"):
        rows: list[list[object]] = [["ID", "Date", "Item", "Qty", "Unit", "Unit Price", "Total (INR)", "Payment", "Customer"]]
        for r in report["sales"]:
            rows.append([
                r.get("id"), str(r.get("created_at") or "")[:19],
                r.get("item_name"), r.get("quantity"), r.get("unit"),
                r.get("unit_price"), r.get("total_price"), r.get("payment_mode"), r.get("customer_name") or "",
            ])
        sections.append(("Sales", rows))

    if report["scope"] in ("all", "expenses"):
        rows = [["ID", "Date", "Category", "Description", "Amount (INR)"]]
        for r in report["expenses"]:
            rows.append([
                r.get("id"), str(r.get("created_at") or "")[:19],
                r.get("category"), r.get("description") or "", r.get("amount"),
            ])
        sections.append(("Expenses", rows))

    if report["scope"] in ("all", "dealers"):
        rows = [["ID", "Dealer Name", "Phone", "Total Credit (INR)", "Total Paid (INR)", "Balance Due (INR)"]]
        for r in report["dealers"]:
            rows.append([
                r.get("id"), r.get("name"), r.get("phone") or "",
                r.get("total_credit"), r.get("total_paid"), r.get("balance"),
            ])
        sections.append(("Dealers", rows))

    if report["scope"] in ("all", "tailor"):
        rows = [["ID", "Date", "Customer", "Phone", "Garment", "Measurements", "Charge", "Advance", "Balance Due", "Delivery", "Status"]]
        for r in report["tailor_orders"]:
            meas = ", ".join(f"{k}:{v}" for k, v in (r.get("measurements") or {}).items())
            rows.append([
                r.get("id"), str(r.get("created_at") or "")[:10],
                r.get("customer_name"), r.get("customer_phone") or "", r.get("garment_type"),
                meas, r.get("total_charge"), r.get("advance_paid"), r.get("balance_due"),
                r.get("delivery_date") or "", r.get("status"),
            ])
        sections.append(("Tailor Orders", rows))

    return sections


def render_csv(report: dict) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    for title, rows in _build_sections(report):
        writer.writerow([f"=== {title} ==="])
        for row in rows:
            writer.writerow([_safe_spreadsheet_str(c) if isinstance(c, str) else c for c in row])
        writer.writerow([])
    return ("\ufeff" + buf.getvalue()).encode("utf-8")


def _col_letter(idx: int) -> str:
    res = ""
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        res = chr(65 + rem) + res
    return res


def _build_worksheet_xml(rows: list[list[object]]) -> str:
    parts = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
    ]
    for r_idx, row in enumerate(rows, 1):
        parts.append(f'<row r="{r_idx}">')
        for c_idx, val in enumerate(row, 1):
            if val is None or val == "":
                continue
            ref = f"{_col_letter(c_idx)}{r_idx}"
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                parts.append(f'<c r="{ref}"><v>{val}</v></c>')
            else:
                safe = _xml_escape(_safe_spreadsheet_str(val))
                parts.append(f'<c r="{ref}" t="inlineStr"><is><t>{safe}</t></is></c>')
        parts.append("</row>")
    parts.append("</sheetData></worksheet>")
    return "".join(parts)


def render_xlsx(report: dict) -> bytes:
    """Build a valid multi-sheet OpenXML .xlsx workbook using Python stdlib only."""
    sections = _build_sections(report)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        content_types = [
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
            '<Default Extension="xml" ContentType="application/xml"/>',
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
        ]
        wb_sheets = []
        wb_rels = []
        for idx, (title, rows) in enumerate(sections, 1):
            sheet_name = _xml_escape(title[:31])
            content_types.append(
                f'<Override PartName="/xl/worksheets/sheet{idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            )
            wb_sheets.append(f'<sheet name="{sheet_name}" sheetId="{idx}" r:id="rId{idx}"/>')
            wb_rels.append(
                f'<Relationship Id="rId{idx}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{idx}.xml"/>'
            )
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", _build_worksheet_xml(rows).encode("utf-8"))

        content_types.append("</Types>")
        zf.writestr("[Content_Types].xml", "".join(content_types).encode("utf-8"))
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>",
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f"<sheets>{''.join(wb_sheets)}</sheets></workbook>",
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f"{''.join(wb_rels)}</Relationships>",
        )
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Text, JSON, HTML & Pure-Python PDF Builders
# ---------------------------------------------------------------------------

def render_text(report: dict) -> bytes:
    s = report["summary"]
    shop = report["shop"]
    lines = [
        "==========================================",
        f"KANAKKU AI REPORT - {shop['shop_name']}",
        f"Period: {report['period_label']} | Generated: {report['generated_at']}",
        "==========================================",
        f"Total Revenue : INR {s['total_revenue']:,.2f} ({s['sales_count']} sales)",
        f"Total Expenses: INR {s['total_expenses']:,.2f} ({s['expenses_count']} entries)",
        f"Net Profit    : INR {s['net_profit']:,.2f}",
        f"Dealer Dues   : INR {s['dealer_balance_due']:,.2f}",
        f"Tailor Due    : INR {s['tailor_balance_receivable']:,.2f}",
        "",
    ]
    for title, rows in _build_sections(report)[1:]:
        lines.append(f"--- {title} ---")
        if len(rows) <= 1:
            lines.append("(No records)")
        else:
            headers = rows[0]
            for r in rows[1:]:
                summary_cols = [f"{headers[i]}={r[i]}" for i in range(min(len(headers), len(r))) if r[i] not in ("", None)]
                lines.append(" • " + " | ".join(summary_cols))
        lines.append("")
    return "\n".join(lines).encode("utf-8")


def render_html(report: dict) -> bytes:
    s = report["summary"]
    shop = report["shop"]
    esc = lambda v: html.escape("" if v is None else str(v))
    tables_html = []
    for title, rows in _build_sections(report)[1:]:
        head = "".join(f"<th>{esc(h)}</th>" for h in rows[0])
        body_rows = "".join(
            "<tr>" + "".join(f"<td>{esc(c)}</td>" for c in r) + "</tr>" for r in rows[1:]
        ) or f'<tr><td colspan="{len(rows[0])}" style="text-align:center;color:#64748b">No records in this period</td></tr>'
        tables_html.append(
            f"<h2>{esc(title)}</h2><table><thead><tr>{head}</tr></thead><tbody>{body_rows}</tbody></table>"
        )

    doc = f"""<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><title>Kanakku AI Report</title>
<style>
body{{font-family:system-ui,-apple-system,sans-serif;max-width:960px;margin:24px auto;padding:0 16px;color:#0f172a}}
h1{{margin:0 0 4px;color:#047857}} .meta{{color:#475569;font-size:13px;margin-bottom:16px}}
.cards{{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:20px}}
.card{{border:1px solid #cbd5e1;border-radius:10px;padding:12px;background:#f8fafc}}
.card span{{font-size:11px;color:#64748b;text-transform:uppercase}} .card strong{{display:block;font-size:18px;margin-top:4px}}
table{{width:100%;border-collapse:collapse;margin-bottom:22px;font-size:13px}}
th,td{{border:1px solid #e2e8f0;padding:7px 9px;text-align:left}} th{{background:#f1f5f9;font-weight:600}}
@media print{{button{{display:none}}}}
</style></head><body>
<button onclick="window.print()" style="float:right;padding:8px 14px;background:#059669;color:#fff;border:0;border-radius:8px;cursor:pointer">Print / Save PDF</button>
<h1>Kanakku AI Financial Statement</h1>
<p class="meta"><strong>{esc(shop['shop_name'])}</strong> • Period: {esc(report['period_label'])} • Generated: {esc(report['generated_at'])}</p>
<div class="cards">
<div class="card"><span>Revenue</span><strong>₹{s['total_revenue']:,.2f}</strong></div>
<div class="card"><span>Expenses</span><strong>₹{s['total_expenses']:,.2f}</strong></div>
<div class="card"><span>Net Profit</span><strong>₹{s['net_profit']:,.2f}</strong></div>
<div class="card"><span>Dealer Dues</span><strong>₹{s['dealer_balance_due']:,.2f}</strong></div>
<div class="card"><span>Tailor Receivable</span><strong>₹{s['tailor_balance_receivable']:,.2f}</strong></div>
</div>
{''.join(tables_html)}
</body></html>"""
    return doc.encode("utf-8")


def _pdf_escape(text: str) -> str:
    """Convert Unicode text safely to Type1 Helvetica Latin-1 PDF string literal."""
    ascii_safe = text.encode("latin-1", errors="replace").decode("latin-1")
    return ascii_safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def render_pdf(report: dict) -> bytes:
    """Generate a valid multi-page A4 PDF statement without external PDF libraries."""
    lines_with_bold: list[tuple[str, bool]] = []
    s = report["summary"]
    shop = report["shop"]

    lines_with_bold.append((f"KANAKKU AI FINANCIAL STATEMENT", True))
    lines_with_bold.append((f"Shop: {shop['shop_name']} | Type: {shop['business_type']}", False))
    lines_with_bold.append((f"Period: {report['period_label']} | Generated: {report['generated_at']}", False))
    lines_with_bold.append(("", False))
    lines_with_bold.append((f"Revenue: INR {s['total_revenue']:,.2f} | Expenses: INR {s['total_expenses']:,.2f} | Profit: INR {s['net_profit']:,.2f}", True))
    lines_with_bold.append((f"Dealer Balance Due: INR {s['dealer_balance_due']:,.2f} | Tailor Due: INR {s['tailor_balance_receivable']:,.2f}", False))
    lines_with_bold.append(("------------------------------------------------------------------------------------", False))

    for title, rows in _build_sections(report)[1:]:
        lines_with_bold.append((f"[{title}]", True))
        if len(rows) <= 1:
            lines_with_bold.append(("  (No records)", False))
        else:
            headers = rows[0]
            lines_with_bold.append(("  " + " | ".join(str(h) for h in headers)[:95], True))
            for r in rows[1:]:
                row_txt = "  " + " | ".join(str(c) for c in r)
                lines_with_bold.append((row_txt[:95], False))
        lines_with_bold.append(("", False))

    # Paginate cleanly (~48 lines per A4 portrait page)
    pages = [lines_with_bold[i : i + 48] for i in range(0, len(lines_with_bold), 48)] or [[]]
    objects: list[bytes] = []
    # Obj 1: Catalog, Obj 2: Pages, Obj 3: Font Regular, Obj 4: Font Bold
    objects.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    page_ids = []
    next_obj_id = 5
    page_objs = []
    for p_lines in pages:
        content_id = next_obj_id
        page_id = next_obj_id + 1
        next_obj_id += 2
        page_ids.append(page_id)

        stream_cmds = ["BT", "/F2 11 Tf", "40 795 Td", "15 TL"]
        first = True
        for txt, is_bold in p_lines:
            font = "/F2 10 Tf" if is_bold else "/F1 9.5 Tf"
            stream_cmds.append(font)
            if first:
                stream_cmds.append(f"({_pdf_escape(txt)}) Tj")
                first = False
            else:
                stream_cmds.append(f"T* ({_pdf_escape(txt)}) Tj")
        stream_cmds.append("ET")
        stream_bytes = "\n".join(stream_cmds).encode("latin-1")

        page_objs.append(
            f"{content_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )
        page_objs.append(
            f"{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>\nendobj\n".encode("ascii")
        )

    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>\nendobj\n".encode("ascii"))
    objects.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    objects.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")
    objects.extend(page_objs)

    pdf = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf))
        pdf.extend(obj)
    xref_pos = len(pdf)
    pdf.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        pdf.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    pdf.extend(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(pdf)


def generate_report_file(
    shop_id: int,
    fmt: str = "pdf",
    period: str = "all",
    scope: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
) -> tuple[bytes, str, str]:
    """
    Generate report bytes, MIME type, and download filename for the requested format.
    Supported formats: pdf, xlsx, csv, json, html, txt.
    """
    report = collect_report_data(
        shop_id=shop_id,
        period=period,
        scope=scope,
        start_date=start_date,
        end_date=end_date,
    )
    f = (fmt or "pdf").lower().strip()
    stamp = date.today().isoformat()
    base = f"kanakku-{scope}-{period}-{stamp}"

    if f == "csv":
        return render_csv(report), "text/csv; charset=utf-8", f"{base}.csv"
    if f in ("xlsx", "excel"):
        return (
            render_xlsx(report),
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            f"{base}.xlsx",
        )
    if f == "json":
        return (
            json.dumps(report, ensure_ascii=False, indent=2, default=str).encode("utf-8"),
            "application/json; charset=utf-8",
            f"{base}.json",
        )
    if f == "html":
        return render_html(report), "text/html; charset=utf-8", f"{base}.html"
    if f in ("txt", "text", "md"):
        return render_text(report), "text/plain; charset=utf-8", f"{base}.txt"
    if f == "pdf":
        return render_pdf(report), "application/pdf", f"{base}.pdf"

    raise ValueError(f"Unsupported export format '{fmt}'. Use pdf, xlsx, csv, json, html, or txt.")
