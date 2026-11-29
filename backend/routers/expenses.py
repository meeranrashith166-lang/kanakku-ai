"""
Expenses Router — CRUD endpoints for expense tracking.
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend import database as db
from backend.services.security import require_auth, sanitize_text

router = APIRouter(prefix="/api/expenses", tags=["expenses"], dependencies=[Depends(require_auth)])


class ExpenseCreate(BaseModel):
    category: str = Field(..., min_length=1, max_length=40)
    amount: float = Field(..., gt=0, le=100000000)
    description: Optional[str] = Field(None, max_length=250)


@router.get("")
def list_expenses(
    month: Optional[str] = Query(None, description="Filter by month (YYYY-MM)"),
):
    """List expenses with optional month filter."""
    expenses = db.get_expenses(month=month)
    total = sum(e["amount"] for e in expenses)
    return {"expenses": expenses, "count": len(expenses), "total": total}


@router.post("")
def create_expense(expense: ExpenseCreate):
    """Create a new expense."""
    new_expense = db.create_expense(
        category=sanitize_text(expense.category, 40) or "misc",
        amount=expense.amount,
        description=sanitize_text(expense.description, 250) if expense.description else None,
    )
    return {"expense": new_expense, "message": "Expense recorded successfully"}


@router.delete("/{expense_id}")
def delete_expense(expense_id: int):
    """Delete an expense by ID."""
    deleted = db.delete_expense(expense_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Expense not found")
    return {"message": "Expense deleted successfully", "id": expense_id}


@router.get("/summary")
def expense_summary(
    month: Optional[str] = Query(None, description="Filter by month (YYYY-MM)"),
):
    """Get expense totals grouped by category."""
    summary = db.get_expense_summary(month=month)
    grand_total = sum(item["total"] for item in summary)
    by_category = [{"category": item["category"], "amount": item["total"], "count": item["count"]} for item in summary]
    return {
        "summary": summary,
        "by_category": by_category,
        "grand_total": grand_total,
        "monthly_total": grand_total,
    }
