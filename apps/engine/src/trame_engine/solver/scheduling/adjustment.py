"""Vérification d'un ajustement à la main par la PE (US-070, ADR-0005).

Un ajustement retire et ajoute des affectations d'un seul coup : donner, échanger, déplacer, retirer
ou affecter un créneau sont le même geste pour le moteur. Rien n'est enregistré ici.
"""

from collections import Counter
from dataclasses import dataclass, replace
from typing import Literal

from trame_engine.solver.scheduling.evaluation import Evaluation, evaluate_schedule
from trame_engine.solver.scheduling.rules.base import Violation
from trame_engine.solver.scheduling.week import Assignment, Schedule, Week


class InapplicableAdjustmentError(ValueError):
    """L'ajustement ne correspond pas au planning reçu : aucune règle n'est jugée."""


@dataclass(frozen=True, slots=True)
class Adjustment:
    removed: Schedule
    added: Schedule


@dataclass(frozen=True, slots=True)
class ShiftCoverage:
    """Un shift touché par l'ajustement, tel qu'il serait couvert ensuite."""

    shift_id: str
    required: int
    assigned: int


@dataclass(frozen=True, slots=True)
class AdjustmentCheck:
    """Le verdict de la PE sur les salariés concernés, et ce que l'ajustement devient."""

    verdict: Literal["FEASIBLE", "INFEASIBLE"]
    # Vrai aussi pour un planning non conforme dont les seuls écarts sont des heures à compléter.
    accepted: bool
    violations: tuple[Violation, ...]
    coverage: tuple[ShiftCoverage, ...]


def check_adjustment(week: Week, schedule: Schedule, adjustment: Adjustment) -> AdjustmentCheck:
    """Juge le planning obtenu, ou lève `InapplicableAdjustmentError`."""
    _ensure_applicable(week, schedule, adjustment)
    adjusted = (schedule - adjustment.removed) | adjustment.added
    coverage = _coverage_after(week, adjusted, adjustment)
    evaluation = _evaluate_concerned_employees(week, adjusted, adjustment)
    return AdjustmentCheck(
        verdict=evaluation.verdict,
        accepted=not any(violation.blocking for violation in evaluation.violations),
        violations=evaluation.violations,
        coverage=coverage,
    )


def _ensure_applicable(week: Week, schedule: Schedule, adjustment: Adjustment) -> None:
    if not adjustment.removed and not adjustment.added:
        msg = "L'ajustement ne change rien."
        raise InapplicableAdjustmentError(msg)
    _ensure_known(week, schedule | adjustment.added)
    for assignment in _in_order(adjustment.removed - schedule):
        msg = f"{_describe(assignment)} n'est pas dans le planning."
        raise InapplicableAdjustmentError(msg)
    for assignment in _in_order(adjustment.added & schedule):
        msg = f"{_describe(assignment)} est déjà dans le planning."
        raise InapplicableAdjustmentError(msg)


def _ensure_known(week: Week, assignments: Schedule) -> None:
    shift_ids = {shift.id for shift in week.shifts}
    employee_ids = {employee.id for employee in week.employees}
    for assignment in _in_order(assignments):
        if assignment.shift_id not in shift_ids:
            msg = f"Shift inconnu : {assignment.shift_id}"
            raise InapplicableAdjustmentError(msg)
        if assignment.employee_id not in employee_ids:
            msg = f"Salarié inconnu : {assignment.employee_id}"
            raise InapplicableAdjustmentError(msg)


def _coverage_after(
    week: Week, adjusted: Schedule, adjustment: Adjustment
) -> tuple[ShiftCoverage, ...]:
    assigned = Counter(assignment.shift_id for assignment in adjusted)
    touched = {assignment.shift_id for assignment in adjustment.removed | adjustment.added}
    coverage: list[ShiftCoverage] = []
    for shift in week.shifts:
        if shift.id not in touched:
            continue
        # Même plafond que le modèle du solveur : jamais plus de personnes que le besoin.
        if assigned[shift.id] > shift.required_count:
            msg = f"Le shift {shift.id} aurait plus de personnes qu'il n'en demande."
            raise InapplicableAdjustmentError(msg)
        coverage.append(ShiftCoverage(shift.id, shift.required_count, assigned[shift.id]))
    return tuple(coverage)


def _evaluate_concerned_employees(
    week: Week, adjusted: Schedule, adjustment: Adjustment
) -> Evaluation:
    """Chaque règle juge un salarié à la fois : les autres gardent le même résultat. S'en tenir aux
    salariés concernés rend la vérification rapide, même pour tous les remplaçants d'un créneau."""
    concerned = {assignment.employee_id for assignment in adjustment.removed | adjustment.added}
    reduced_week = replace(
        week, employees=tuple(employee for employee in week.employees if employee.id in concerned)
    )
    reduced_schedule = frozenset(
        assignment for assignment in adjusted if assignment.employee_id in concerned
    )
    return evaluate_schedule(reduced_week, reduced_schedule)


def _in_order(assignments: Schedule) -> list[Assignment]:
    return sorted(assignments, key=lambda item: (item.shift_id, str(item.employee_id)))


def _describe(assignment: Assignment) -> str:
    return f"L'affectation {assignment.shift_id} / {assignment.employee_id}"
