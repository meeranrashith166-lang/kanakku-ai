"""
Sales Router — CRUD endpoints for sales records.
"""

from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend import database as db
from backend.services.security import require_auth, sanitize_text

router = APIRouter(prefix="/api/sales", tags=["sales"], dependencies=[Depends(require_auth)])


class SaleCreate(BaseModel):
    item_name: str = Field(..., min_length=1, max_length=120)
    quantity: float = Field(1, gt=0, le=100000)
    unit: str = Field("piece", max_length=30)
    unit_price: float = Field(0, ge=0, le=10000000)
    total_price: float = Field(0, ge=0, le=10000000)
    payment_mode: Literal["cash", "upi", "credit"] = "cash"
    customer_name: Optional[str] = Field(None, max_length=120)
    language: str = Field("ta", max_length=10)


@router.get("")
def list_sales(
    date: Optional[str] = Query(None, description="Filter by exact date (YYYY-MM-DD)"),
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
):
    """List sales with optional date filters."""
    sales = db.get_sales(sale_date=date, start_date=start_date, end_date=end_date)
    return {"sales": sales, "count": len(sales)}


@router.post("")
def create_sale(sale: SaleCreate):
    """Create a sale manually."""
    unit_price = sale.unit_price
    total_price = sale.total_price

    if total_price and not unit_price and sale.quantity:
        unit_price = total_price / sale.quantity
    elif unit_price and not total_price and sale.quantity:
        total_price = unit_price * sale.quantity

    new_sale = db.create_sale(
        item_name=sanitize_text(sale.item_name, 120) or "Item",
        quantity=sale.quantity,
        unit=sanitize_text(sale.unit, 30) or "piece",
        unit_price=unit_price,
        total_price=total_price,
        payment_mode=sale.payment_mode,
        customer_name=sanitize_text(sale.customer_name, 120) if sale.customer_name else None,
        language=sale.language,
    )
    return {"sale": new_sale, "message": "Sale created successfully"}


@router.delete("/{sale_id}")
def delete_sale(sale_id: int):
    """Delete a sale by ID."""
    deleted = db.delete_sale(sale_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Sale not found")
    return {"message": "Sale deleted successfully", "id": sale_id}


@router.get("/today")
def today_sales():
    """Get today's sales summary."""
    summary = db.get_today_sales_summary()
    sales = db.get_today_sales()
    return {
        "summary": summary,
        "sales": sales,
        "total": summary["total_revenue"],
    }
