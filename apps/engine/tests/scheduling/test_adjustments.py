"""Vérification d'un ajustement à la main (US-070, scénarios de l'issue #125), moteur seul."""

from datetime import date
from uuid import UUID

import pytest
from hypothesis import given
from hypothesis import strategies as st
from test_coherence import EXAMPLES, RULE_SETS, schedules, weeks
from week_builders import (
    AFTERNOON,
    CACES_3,
    MORNING,
    WeekBuilder,
    day_of_week,
    local_instant,
)

from trame_engine.solver.scheduling import (
    Adjustment,
    Assignment,
    InapplicableAdjustmentError,
    MissingSkill,
    Schedule,
    ShiftCoverage,
    Violation,
    Week,
    check_adjustment,
    evaluate_schedule,
    read_week,
)

CAMILLE = UUID("0190f0a0-0000-7000-8000-000000000041")
YANIS = UUID("0190f0a0-0000-7000-8000-000000000042")
INES = UUID("0190f0a0-0000-7000-8000-000000000043")

MONDAY_AFTERNOON = "lundi-apres-midi"
TUESDAY_MORNING = "mardi-matin"
WEDNESDAY_MORNING = "mercredi-matin"


def three_shifts() -> WeekBuilder:
    return (
        WeekBuilder()
        .shift(MONDAY_AFTERNOON, day_of_week(0), AFTERNOON)
        .shift(TUESDAY_MORNING, day_of_week(1), MORNING)
        .shift(WEDNESDAY_MORNING, day_of_week(2), MORNING)
    )


def held(*assignments: tuple[str, UUID]) -> Schedule:
    return frozenset(Assignment(shift_id, employee_id) for shift_id, employee_id in assignments)


def adjustment(*, removed: Schedule = frozenset(), added: Schedule = frozenset()) -> Adjustment:
    return Adjustment(removed=removed, added=added)


def test_donner_un_creneau_a_un_remplacant_possible() -> None:
    week = read_week(three_shifts().employee(CAMILLE).employee(YANIS).build())
    schedule = held((TUESDAY_MORNING, CAMILLE))

    check = check_adjustment(
        week,
        schedule,
        adjustment(removed=held((TUESDAY_MORNING, CAMILLE)), added=held((TUESDAY_MORNING, YANIS))),
    )

    assert check.verdict == "FEASIBLE"
    assert check.accepted
    assert check.violations == ()
    assert check.coverage == (ShiftCoverage(TUESDAY_MORNING, required=1, assigned=1),)


def test_repos_trop_court_refuse_avec_le_repos_mesure_et_le_minimum() -> None:
    week = read_week(three_shifts().employee(CAMILLE).build())

    check = check_adjustment(
        week,
        held((MONDAY_AFTERNOON, CAMILLE)),
        adjustment(added=held((TUESDAY_MORNING, CAMILLE))),
    )

    assert check.verdict == "INFEASIBLE"
    assert not check.accepted
    # De 20 h 50 à 6 h : 9 h 10 de repos, pour 11 h au moins.
    assert check.violations == (
        Violation(
            "REPOS_QUOTIDIEN_MIN",
            CAMILLE,
            (MONDAY_AFTERNOON, TUESDAY_MORNING),
            measured_minutes=550,
            limit_minutes=660,
        ),
    )


def test_repos_mesure_en_temps_ecoule_la_nuit_du_passage_a_l_heure_d_ete() -> None:
    saturday, sunday = date(2027, 3, 27), date(2027, 3, 28)
    week = read_week(
        WeekBuilder(week_starts_on=date(2027, 3, 22))
        .shift("samedi-apres-midi", saturday, AFTERNOON)
        .shift("dimanche-matin", sunday, MORNING)
        .employee(CAMILLE)
        .build()
    )

    check = check_adjustment(
        week,
        held(("samedi-apres-midi", CAMILLE)),
        adjustment(added=held(("dimanche-matin", CAMILLE))),
    )

    # L'horloge montre 9 h 10 ; la nuit a une heure de moins.
    assert [violation.measured_minutes for violation in check.violations] == [490]


def test_habilitation_expiree_refuse_avec_sa_derniere_date_de_validite() -> None:
    week = read_week(
        three_shifts().employee(CAMILLE, qualifications={CACES_3: day_of_week(1)}).build()
    )

    check = check_adjustment(week, held(), adjustment(added=held((WEDNESDAY_MORNING, CAMILLE))))

    assert not check.accepted
    assert check.violations == (
        Violation(
            "HABILITATION_REQUISE",
            CAMILLE,
            (WEDNESDAY_MORNING,),
            missing_skills=(MissingSkill(CACES_3, expired_on=day_of_week(1)),),
        ),
    )


def test_habilitation_jamais_detenue_sans_date() -> None:
    week = read_week(three_shifts().employee(CAMILLE, qualifications={}).build())

    check = check_adjustment(week, held(), adjustment(added=held((WEDNESDAY_MORNING, CAMILLE))))

    assert check.violations[0].missing_skills == (MissingSkill(CACES_3, expired_on=None),)


def test_sous_le_minimum_du_contrat_accepte_et_signale_a_completer() -> None:
    week = read_week(three_shifts().employee(CAMILLE, weekly_minutes=(840, 2100)).build())
    schedule = held((TUESDAY_MORNING, CAMILLE), (WEDNESDAY_MORNING, CAMILLE))

    check = check_adjustment(week, schedule, adjustment(removed=held((WEDNESDAY_MORNING, CAMILLE))))

    # La PE juge toujours le planning non conforme ; seul l'ajustement est accepté.
    assert check.verdict == "INFEASIBLE"
    assert check.accepted
    assert check.violations == (
        Violation(
            "VOLUME_CONTRACTUEL",
            CAMILLE,
            (TUESDAY_MORNING,),
            blocking=False,
            measured_minutes=420,
            limit_minutes=840,
        ),
    )
    assert check.coverage == (ShiftCoverage(WEDNESDAY_MORNING, required=1, assigned=0),)


def test_au_dessus_du_maximum_du_contrat_refuse() -> None:
    week = read_week(three_shifts().employee(CAMILLE, weekly_minutes=(0, 420)).build())

    check = check_adjustment(
        week,
        held((TUESDAY_MORNING, CAMILLE)),
        adjustment(added=held((WEDNESDAY_MORNING, CAMILLE))),
    )

    assert not check.accepted
    [violation] = check.violations
    assert violation.rule_id == "VOLUME_CONTRACTUEL"
    assert violation.blocking
    assert (violation.measured_minutes, violation.limit_minutes) == (840, 420)


def test_durees_quotidienne_et_hebdomadaire_mesurees_face_a_leur_maximum() -> None:
    builder = (
        WeekBuilder()
        .shift("lundi-matin", day_of_week(0), MORNING)
        .shift(MONDAY_AFTERNOON, day_of_week(0), AFTERNOON)
        .employee(CAMILLE)
    )
    builder.rules = [
        {"id": "DUREE_QUOTIDIENNE_MAX", "maximumMinutes": 600},
        {"id": "DUREE_HEBDOMADAIRE_MAX", "maximumMinutes": 700},
    ]

    check = check_adjustment(
        read_week(builder.build()),
        held(("lundi-matin", CAMILLE)),
        adjustment(added=held((MONDAY_AFTERNOON, CAMILLE))),
    )

    measures = [
        (violation.rule_id, violation.measured_minutes, violation.limit_minutes)
        for violation in check.violations
    ]
    assert measures == [
        ("DUREE_QUOTIDIENNE_MAX", 840, 600),
        ("DUREE_HEBDOMADAIRE_MAX", 840, 700),
    ]


def test_echange_verifie_en_une_fois_pour_les_deux_personnes() -> None:
    """Yanis était en congé mercredi : l'échange est refusé, bien qu'il convienne à Camille."""
    absent_on_wednesday = (
        (local_instant(day_of_week(2), MORNING[0]), local_instant(day_of_week(2), MORNING[1])),
    )
    week = read_week(
        three_shifts()
        .employee(CAMILLE)
        .employee(YANIS, unavailabilities=absent_on_wednesday)
        .build()
    )
    schedule = held((WEDNESDAY_MORNING, CAMILLE), (TUESDAY_MORNING, YANIS))
    exchanged = held((WEDNESDAY_MORNING, YANIS), (TUESDAY_MORNING, CAMILLE))

    check = check_adjustment(week, schedule, adjustment(removed=schedule, added=exchanged))

    assert not check.accepted
    assert [(violation.rule_id, violation.employee_id) for violation in check.violations] == [
        ("INDISPONIBILITE", YANIS)
    ]


def test_un_ecart_d_une_personne_non_concernee_n_est_pas_impute_a_l_ajustement() -> None:
    week = read_week(
        three_shifts().employee(CAMILLE).employee(INES, weekly_minutes=(840, 2100)).build()
    )

    check = check_adjustment(week, held(), adjustment(added=held((TUESDAY_MORNING, CAMILLE))))

    assert check.verdict == "FEASIBLE"


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        (adjustment(), "ne change rien"),
        (adjustment(removed=held((WEDNESDAY_MORNING, CAMILLE))), "n'est pas dans le planning"),
        (adjustment(added=held((TUESDAY_MORNING, CAMILLE))), "est déjà dans le planning"),
        (adjustment(added=held((TUESDAY_MORNING, YANIS))), "plus de personnes"),
        (adjustment(added=held(("inconnu", YANIS))), "Shift inconnu"),
        (adjustment(added=held((WEDNESDAY_MORNING, INES))), "Salarié inconnu"),
    ],
)
def test_ajustement_inapplicable_au_planning_affiche(change: Adjustment, reason: str) -> None:
    week = read_week(three_shifts().employee(CAMILLE).employee(YANIS).build())

    with pytest.raises(InapplicableAdjustmentError, match=reason):
        check_adjustment(week, held((TUESDAY_MORNING, CAMILLE)), change)


@pytest.mark.parametrize("rule_set", RULE_SETS.keys())
def test_la_verification_dit_la_meme_chose_que_la_pe_de_toute_la_semaine(rule_set: str) -> None:
    """La vérification ne juge que les salariés concernés : elle ne doit rien manquer sur eux."""

    @EXAMPLES
    @given(data=st.data(), week=weeks(RULE_SETS[rule_set]))
    def property_holds(data: st.DataObject, week: Week) -> None:
        before, after = data.draw(schedules(week)), data.draw(schedules(week))
        if before == after:
            return
        change = Adjustment(removed=before - after, added=after - before)
        concerned = {assignment.employee_id for assignment in before ^ after}

        check = check_adjustment(week, before, change)

        whole_week = evaluate_schedule(week, after).violations
        assert set(check.violations) == {
            violation for violation in whole_week if violation.employee_id in concerned
        }

    property_holds()
