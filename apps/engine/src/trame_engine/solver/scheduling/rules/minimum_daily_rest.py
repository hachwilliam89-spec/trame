"""REPOS_QUOTIDIEN_MIN : repos minimal entre deux shifts (C. trav. art. L3131-1).

Le repos se mesure en temps écoulé, d'un instant à l'autre : une nuit de changement d'heure compte
une heure de plus ou de moins que ce que montre l'horloge (ADR-0019).
"""

from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID

from trame_engine.solver.scheduling.rules.base import PairwiseRule, Violation
from trame_engine.solver.scheduling.week import Shift


@dataclass(frozen=True, slots=True)
class MinimumDailyRest(PairwiseRule):
    minimum_minutes: int
    rule_id = "REPOS_QUOTIDIEN_MIN"

    def conflicts(self, earlier: Shift, later: Shift) -> bool:
        if earlier.overlaps(later):
            # Le chevauchement relève de UN_SEUL_SHIFT : chaque règle ne juge que ce qu'elle porte.
            return False
        return rest_between(earlier, later) < timedelta(minutes=self.minimum_minutes)

    def violation(self, employee_id: UUID, earlier: Shift, later: Shift) -> Violation:
        return Violation(
            self.rule_id,
            employee_id,
            (earlier.id, later.id),
            measured_minutes=rest_between(earlier, later) // timedelta(minutes=1),
            limit_minutes=self.minimum_minutes,
        )


def rest_between(earlier: Shift, later: Shift) -> timedelta:
    return later.starts_at - earlier.ends_at
