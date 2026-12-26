# Booking configuration architecture

The effective booking configuration has two scopes:

| Scope | Canonical source | Fields |
| --- | --- | --- |
| Common business policy | `booking_settings`, `booking_durations`, and the existing global revision/publication workflow | timezone, session durations, booking interval, hold and group deadlines, paid cancellation window, advance-booking limit |
| Pod operational state | `pod_booking_configurations`, selected by `pod_id` | operating hours, cleaning windows, changeover buffer, exceptions, maintenance/closure state |
| Pod pricing | `booking_pricing_rules` with non-null `pod_id` | active pricing rules and pod default |

`fitpod_build_pod_booking_configuration()` is used as the common-policy
source after the per-pod migration. The effective resolver overlays only
operational fields from the selected pod. Copied common fields retained in
the pod JSON are compatibility data and are not authoritative. A missing
selected-pod configuration fails closed; it never falls back to another pod.

Before scoped publication, the effective selection key includes the global and
selected-pod configuration versions. After cutover, it includes the shared
revision number and the selected pod ID. Duration and options reads,
availability, quotes and reservation validation use the same inputs.

The existing revision scheduler also supports scoped pod publication after the
additive migration described in [Scoped Booking Settings publication](scoped-booking-publication.md).
Before cutover, pod PATCH updates remain immediate operational updates. After
cutover, the existing pod rows serve as immutable operational baselines and the
restricted publisher records operational changes in the shared revision stream.
