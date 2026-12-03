"""Unified mission Step -> Sub-step registry for multi-step interactive missions.

Supports `design` (Madar), `rocketlab` (RocketLab), and `drone` (Drone Bench).
Single source of truth shared across:
- LMS program checklist authoring & item progress (`services/lms/program.py`)
- Cohort step selection & instructor gating (`services/missions/step_selection.py`, `gating.py`)
- Cohort progress grid & student profile phases (`services/lms/admin_progress.py`)
- Cohort Individual + Team analytics step/sub-step funnels (`services/competitions/analytics.py`)
"""

from __future__ import annotations

from dataclasses import dataclass

MULTI_STEP_KINDS: frozenset[str] = frozenset({"design", "rocketlab", "drone"})


@dataclass(frozen=True)
class SubStepDef:
    key: str
    label: str
    optional: bool = False


@dataclass(frozen=True)
class StepDef:
    key: str
    label: str
    attachable: bool = True
    selectable: bool = True
    gateable: bool = True
    prereqs: tuple[str, ...] = ()
    substeps: tuple[SubStepDef, ...] = ()


DESIGN_STEPS: tuple[StepDef, ...] = (
    StepDef(key="setup", label="Name the mission", attachable=True, selectable=False, gateable=False),
    StepDef(key="components", label="Components", prereqs=()),
    StepDef(key="conops", label="CONOPS", prereqs=()),
    StepDef(key="data_budget", label="Data", prereqs=("components",)),
    StepDef(key="power_budget", label="Power", prereqs=("components",)),
    StepDef(key="link_budget", label="Link", prereqs=()),
    StepDef(
        key="downlink",
        label="Downlink",
        attachable=False,
        selectable=False,
        gateable=True,
        prereqs=("components", "data_budget", "link_budget"),
    ),
    StepDef(key="mass_budget", label="Mass", prereqs=("components",)),
    StepDef(key="cost_budget", label="Cost", prereqs=("components",)),
    StepDef(key="report", label="Report", attachable=True, selectable=False, gateable=False),
    StepDef(key="poster", label="Poster", prereqs=()),
)


ROCKETLAB_STEPS: tuple[StepDef, ...] = (
    StepDef(
        key="basics",
        label="Rocketry Basics",
        prereqs=(),
        substeps=(
            SubStepDef("forces", "Forces on a rocket"),
            SubStepDef("thrust", "Action & reaction"),
            SubStepDef("rocketeq", "Rocket equation"),
            SubStepDef("phases", "Phases of flight"),
            SubStepDef("stability", "Centre of pressure & CG"),
            SubStepDef("recovery", "Parachute recovery"),
        ),
    ),
    StepDef(
        key="dynamics",
        label="Aircraft vs Rocket",
        prereqs=("basics",),
        substeps=(
            SubStepDef("powered", "Powered ascent"),
            SubStepDef("coast", "Coast phase"),
            SubStepDef("apogee", "Apogee & turnover"),
            SubStepDef("descent", "Descent under parachute"),
        ),
    ),
    StepDef(
        key="propulsion_lab",
        label="Propulsion Lab",
        prereqs=("basics",),
        substeps=(
            SubStepDef("select_vehicle", "Select vehicle"),
            SubStepDef("select_propulsion", "Select propulsion"),
            SubStepDef("configure", "Configure"),
            SubStepDef("predict", "Predict"),
            SubStepDef("simulate", "Simulate"),
            SubStepDef("compare", "Compare"),
            SubStepDef("optimize", "Optimize"),
        ),
    ),
    StepDef(
        key="engines_vehicles",
        label="Engines & Vehicles",
        prereqs=(),
        substeps=(
            SubStepDef("engines", "Engine database"),
            SubStepDef("vehicles", "Launch vehicles"),
            SubStepDef("compare", "Comparison"),
            SubStepDef("exercises", "Exercises & orbit"),
        ),
    ),
    StepDef(
        key="vehicle_design",
        label="Vehicle Design & Sims",
        prereqs=("basics",),
        substeps=(
            SubStepDef("plan", "Plan"),
            SubStepDef("vehicle", "Vehicle"),
            SubStepDef("propulsion", "Propulsion"),
            SubStepDef("configure", "Configure"),
            SubStepDef("simulate", "Simulate"),
            SubStepDef("avionics", "Avionics", optional=True),
        ),
    ),
    StepDef(
        key="flight_campaign",
        label="Flight Campaign & Analysis",
        prereqs=("vehicle_design",),
        substeps=(
            SubStepDef("predict", "Predict"),
            SubStepDef("fly", "Fly"),
            SubStepDef("analyze", "Analyze"),
            SubStepDef("diagnose", "Diagnose"),
            SubStepDef("improve", "Improve"),
            SubStepDef("communicate", "Communicate"),
        ),
    ),
    StepDef(
        key="r2s",
        label="Race 2 Space Motor Bench",
        prereqs=("vehicle_design",),
        substeps=(
            SubStepDef("brief", "Brief"),
            SubStepDef("design", "Design"),
            SubStepDef("pid", "Test stand P&ID"),
            SubStepDef("safety", "Safety review"),
            SubStepDef("cold", "Cold flow"),
            SubStepDef("hot", "Hot fire"),
            SubStepDef("analyse", "Analyse"),
            SubStepDef("report", "Report"),
        ),
    ),
)


DRONE_STEPS: tuple[StepDef, ...] = (
    StepDef(
        key="basics",
        label="Drone Foundations",
        prereqs=(),
        substeps=(
            SubStepDef("components", "Core components & pin rules"),
            SubStepDef("gotchas", "Safety & wiring hazards"),
            SubStepDef("flight_theory", "Multirotor physics & axes"),
            SubStepDef("kits", "Kit architecture selection"),
        ),
    ),
    StepDef(
        key="electrical",
        label="Electrical & Wiring",
        prereqs=("basics",),
        substeps=(
            SubStepDef("power_id", "Components & power rail"),
            SubStepDef("harness", "Main harness & IMU bus"),
            SubStepDef("continuity", "Pre-power continuity & RX"),
            SubStepDef("smoke_test", "First power-up (Smoke Stopper)"),
            SubStepDef("peripherals", "Camera 5V / VBAT divider"),
            SubStepDef("motor_spin", "Motor spin & direction"),
            SubStepDef("fault_hunt", "Bench fault diagnosis"),
        ),
    ),
    StepDef(
        key="pcb",
        label="PCB Design",
        prereqs=("electrical",),
        substeps=(
            SubStepDef("sch", "Schematic & ERC"),
            SubStepDef("rules", "Board rules & IPC-2221"),
            SubStepDef("place", "Footprint placement"),
            SubStepDef("route", "Two-layer routing"),
            SubStepDef("pour", "Copper pour & DRC"),
            SubStepDef("fab", "3D preview & Gerber export"),
        ),
    ),
    StepDef(
        key="mechanical",
        label="Mechanical & Frame",
        prereqs=("basics",),
        substeps=(
            SubStepDef("inspect", "Inspect printed & PCB parts"),
            SubStepDef("gear", "Landing gear & frame prep"),
            SubStepDef("motors", "Mount motors"),
            SubStepDef("arms", "Arms, leads & frame check"),
            SubStepDef("fc_mount", "Flight controller stack"),
            SubStepDef("plugs_cam", "Plugs & camera mount"),
            SubStepDef("battery_cg", "Battery & CG balance"),
            SubStepDef("xt30_power", "Supervised power check"),
            SubStepDef("props", "Propeller installation"),
            SubStepDef("preflight", "Preflight checklist"),
        ),
    ),
    StepDef(
        key="software",
        label="Flight Software",
        prereqs=("basics",),
        substeps=(
            SubStepDef("f00", "00 LEDC motor PWM"),
            SubStepDef("f01", "01 Read the IMU"),
            SubStepDef("f02", "02 Tilt angles"),
            SubStepDef("f03", "03 Complementary filter"),
            SubStepDef("f04", "04 Quad X motor mixer"),
            SubStepDef("f05", "05 Angle hold controller"),
            SubStepDef("f06", "06 Hover controller"),
            SubStepDef("f07", "07 ESP32-CAM server"),
            SubStepDef("f08", "08 Full flight loop"),
            SubStepDef("f09", "09 Bench serial console"),
            SubStepDef("setup_io", "Betaflight / FlightIO setup"),
        ),
    ),
    StepDef(
        key="flight_lab",
        label="Flight Lab & Drone Soccer",
        prereqs=("software",),
        substeps=(
            SubStepDef("hover", "Hover test"),
            SubStepDef("gates", "Gate course"),
            SubStepDef("land", "Precision landing"),
            SubStepDef("step", "Step response"),
            SubStepDef("endure", "Endurance"),
            SubStepDef("fault", "Motor fault diagnosis"),
            SubStepDef("free", "Free flight", optional=True),
            SubStepDef("soccer", "Striker practice"),
            SubStepDef("soccer_ai", "Beat the defenders"),
            SubStepDef("soccer_mp", "Cohort team match", optional=True),
        ),
    ),
)


STEP_DEFINITIONS_BY_KIND: dict[str, tuple[StepDef, ...]] = {
    "design": DESIGN_STEPS,
    "rocketlab": ROCKETLAB_STEPS,
    "drone": DRONE_STEPS,
}


def is_multi_step_kind(kind: str | None) -> bool:
    return bool(kind and kind in STEP_DEFINITIONS_BY_KIND)


def steps_for_kind(kind: str | None) -> tuple[StepDef, ...]:
    if not kind:
        return ()
    return STEP_DEFINITIONS_BY_KIND.get(kind, ())


def step_map_for_kind(kind: str | None) -> dict[str, StepDef]:
    return {s.key: s for s in steps_for_kind(kind)}


def attachable_step_keys_for_kind(kind: str | None) -> frozenset[str]:
    return frozenset(s.key for s in steps_for_kind(kind) if s.attachable)


ALL_ATTACHABLE_STEP_KEYS: frozenset[str] = frozenset(
    s.key
    for defs in STEP_DEFINITIONS_BY_KIND.values()
    for s in defs
    if s.attachable
)


def gateable_steps_for_kind(kind: str | None) -> list[tuple[str, str]]:
    return [(s.key, s.label) for s in steps_for_kind(kind) if s.gateable]


def selectable_prereqs_for_kind(kind: str | None) -> dict[str, tuple[str, ...]]:
    return {s.key: s.prereqs for s in steps_for_kind(kind) if s.selectable}


def selectable_step_keys_for_kind(kind: str | None) -> frozenset[str]:
    return frozenset(selectable_prereqs_for_kind(kind))


def analytics_steps_for_kind(kind: str | None) -> tuple[StepDef, ...]:
    """Steps included in progress/analytics funnels for a given mission kind."""
    if kind == "design":
        return tuple(s for s in DESIGN_STEPS if s.gateable)
    return steps_for_kind(kind)


def expand_prereqs(kind: str | None, selected: set[str]) -> tuple[set[str], list[str]]:
    """Return (expanded_set, unknown_keys) under the kind's dependency graph."""
    prereqs = selectable_prereqs_for_kind(kind)
    valid = frozenset(prereqs)
    unknown = sorted(selected - valid)
    if unknown:
        return set(), unknown
    result: set[str] = set()
    stack = list(selected)
    while stack:
        key = stack.pop()
        if key in result:
            continue
        result.add(key)
        stack.extend(prereqs.get(key, ()))
    return result, []


def serialized_step_catalog() -> dict[str, list[dict]]:
    """Full step + sub-step metadata payload for frontend editors/boards."""
    return {
        kind: [
            {
                "key": s.key,
                "label": s.label,
                "attachable": s.attachable,
                "selectable": s.selectable,
                "gateable": s.gateable,
                "prereqs": list(s.prereqs),
                "substeps": [
                    {"key": sub.key, "label": sub.label, "optional": sub.optional}
                    for sub in s.substeps
                ],
            }
            for s in defs
        ]
        for kind, defs in STEP_DEFINITIONS_BY_KIND.items()
    }
