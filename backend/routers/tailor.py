"""
Tailor Router — CRUD and voice recall endpoints for Tailor measurement cards & orders.
"""

from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend import database as db
from backend.services.security import require_auth

router = APIRouter(prefix="/api/tailor", tags=["tailor"], dependencies=[Depends(require_auth)])


class TailorOrderCreate(BaseModel):
    customer_name: str = Field(..., min_length=1, max_length=120)
    customer_phone: Optional[str] = Field(None, max_length=30)
    garment_type: str = Field("shirt", max_length=40)
    measurements: dict = {}
    total_charge: float = Field(0, ge=0, le=1000000)
    advance_paid: float = Field(0, ge=0, le=1000000)
    delivery_date: Optional[str] = Field(None, max_length=30)
    notes: Optional[str] = Field(None, max_length=400)


class TailorOrderUpdate(BaseModel):
    status: Optional[Literal["pending", "stitched", "delivered"]] = None
    measurements: Optional[dict] = None
    total_charge: Optional[float] = Field(None, ge=0, le=1000000)
    advance_paid: Optional[float] = Field(None, ge=0, le=1000000)
    delivery_date: Optional[str] = Field(None, max_length=30)
    notes: Optional[str] = Field(None, max_length=400)


class CollectBalanceRequest(BaseModel):
    amount: Optional[float] = Field(None, gt=0, le=1000000)


@router.get("/orders")
def list_tailor_orders(
    status: Optional[str] = Query(None, description="Filter by pending, stitched, or delivered"),
    q: Optional[str] = Query(None, description="Search by customer name"),
):
    """List tailor measurement cards & orders."""
    orders = db.get_tailor_orders(status=status, customer_query=q)
    pending_count = sum(1 for o in orders if o["status"] == "pending")
    total_balance_due = sum(float(o.get("balance_due", 0)) for o in orders if o["status"] != "delivered")
    return {
        "orders": orders,
        "count": len(orders),
        "pending_count": pending_count,
        "total_balance_due": total_balance_due,
    }


@router.get("/orders/search")
def search_customer_measurements(
    customer: str = Query(..., description="Customer name to look up"),
    garment_type: Optional[str] = Query(None),
):
    """Recall past measurements for a customer."""
    orders = db.search_tailor_measurements(customer_name=customer, garment_type=garment_type)
    return {"orders": orders, "count": len(orders)}


@router.post("/orders")
def create_order(order: TailorOrderCreate):
    """Create a tailor order and record advance payment if > 0."""
    new_order = db.create_tailor_order(
        customer_name=order.customer_name,
        customer_phone=order.customer_phone,
        garment_type=order.garment_type,
        measurements=order.measurements,
        total_charge=order.total_charge,
        advance_paid=order.advance_paid,
        delivery_date=order.delivery_date,
        notes=order.notes,
    )
    if order.advance_paid > 0:
        db.create_sale(
            item_name=f"{order.customer_name} - {order.garment_type} advance",
            quantity=1,
            unit="order",
            unit_price=order.advance_paid,
            total_price=order.advance_paid,
            payment_mode="cash",
            customer_name=order.customer_name,
            language="ta",
        )
    return {"order": new_order, "message": "Tailor order saved"}


@router.patch("/orders/{order_id}")
def patch_order(order_id: int, update: TailorOrderUpdate):
    """Update status, measurements, or charges for a tailor order."""
    if update.status and update.status not in ("pending", "stitched", "delivered"):
        raise HTTPException(status_code=400, detail="Invalid status")
    updated = db.update_tailor_order(
        order_id=order_id,
        status=update.status,
        measurements=update.measurements,
        total_charge=update.total_charge,
        advance_paid=update.advance_paid,
        delivery_date=update.delivery_date,
        notes=update.notes,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Tailor order not found")
    return {"order": updated, "message": "Order updated"}


@router.post("/orders/{order_id}/collect")
def collect_balance(order_id: int, body: CollectBalanceRequest):
    """Collect remaining balance on a tailor order and log it to sales."""
    updated = db.collect_tailor_balance(order_id=order_id, payment_amount=body.amount)
    if not updated:
        raise HTTPException(status_code=404, detail="Tailor order not found")
    return {"order": updated, "message": "Balance collected"}


@router.delete("/orders/{order_id}")
def remove_order(order_id: int):
    """Delete a tailor order."""
    if not db.delete_tailor_order(order_id):
        raise HTTPException(status_code=404, detail="Tailor order not found")
    return {"message": "Order deleted", "id": order_id}
