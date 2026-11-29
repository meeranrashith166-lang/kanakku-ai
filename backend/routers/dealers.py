"""
Dealers Router — CRUD endpoints for dealer management and transactions.
"""

from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend import database as db
from backend.services.security import require_auth, sanitize_text

router = APIRouter(prefix="/api/dealers", tags=["dealers"], dependencies=[Depends(require_auth)])


class DealerCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    phone: Optional[str] = Field(None, max_length=30)


class TransactionCreate(BaseModel):
    amount: float = Field(..., gt=0, le=100000000)
    transaction_type: Literal["credit", "payment"]
    description: Optional[str] = Field(None, max_length=250)


@router.get("")
def list_dealers():
    """List all dealers with their balances."""
    dealers = db.get_dealers()
    return {"dealers": dealers, "count": len(dealers)}


@router.post("")
def create_dealer(dealer: DealerCreate):
    """Create a new dealer."""
    try:
        new_dealer = db.create_dealer(name=dealer.name, phone=dealer.phone)
        return {"dealer": new_dealer, "message": "Dealer created successfully"}
    except Exception as exc:
        if "UNIQUE" in str(exc):
            raise HTTPException(status_code=409, detail=f"Dealer '{dealer.name}' already exists")
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/{dealer_id}")
def get_dealer(dealer_id: int):
    """Get dealer details with recent transactions."""
    dealer = db.get_dealer_by_id(dealer_id)
    if not dealer:
        raise HTTPException(status_code=404, detail="Dealer not found")

    transactions = db.get_dealer_transactions(dealer_id)
    return {"dealer": dealer, "transactions": transactions}


@router.post("/{dealer_id}/transactions")
def add_transaction(dealer_id: int, txn: TransactionCreate):
    """Add a credit or payment transaction for a dealer."""
    dealer = db.get_dealer_by_id(dealer_id)
    if not dealer:
        raise HTTPException(status_code=404, detail="Dealer not found")

    if txn.transaction_type not in ("credit", "payment"):
        raise HTTPException(
            status_code=400,
            detail="transaction_type must be 'credit' or 'payment'",
        )

    updated_dealer = db.add_dealer_transaction(
        dealer_id=dealer_id,
        amount=txn.amount,
        transaction_type=txn.transaction_type,
        description=sanitize_text(txn.description, 250) if txn.description else None,
    )
    return {
        "dealer": updated_dealer,
        "message": f"{'Credit' if txn.transaction_type == 'credit' else 'Payment'} of ₹{txn.amount} recorded",
    }


@router.get("/{dealer_id}/transactions")
def list_transactions(dealer_id: int):
    """List all transactions for a dealer."""
    dealer = db.get_dealer_by_id(dealer_id)
    if not dealer:
        raise HTTPException(status_code=404, detail="Dealer not found")

    transactions = db.get_dealer_transactions(dealer_id)
    return {"dealer_id": dealer_id, "transactions": transactions, "count": len(transactions)}
