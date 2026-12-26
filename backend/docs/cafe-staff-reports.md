# Staff Café reports API

## Access

`GET /api/staff/cafe/reports` is served by the operational Staff router. Requests use the existing HttpOnly Staff cookie transport and require the existing `operations.cafe_reports.read` permission. The Admin Café reports endpoint is not used by this feature.

## Query parameters

| Parameter | Required | Contract |
| --- | --- | --- |
| `from` | yes | Inclusive local start date, `YYYY-MM-DD`. |
| `to` | yes | Inclusive local end date, `YYYY-MM-DD`; range may not exceed 366 days. |
| `timeZone` | yes | IANA time-zone name used to convert the date boundaries. |
| `orderType` | no | `PRE_ORDER` or `WALK_IN`; omitted means all order types. |

Invalid dates, reversed ranges, unsupported time zones, unsupported order types, and ranges longer than 366 calendar days return HTTP 400.

## Response

Successful responses use the operational Staff envelope `{ "data": { ... } }` (the body also contains `success: true`). The data shape is:

```json
{
  "period": { "from": "2026-12-20", "to": "2026-12-21", "timeZone": "Asia/Colombo" },
  "filters": { "orderType": "all" },
  "generatedAt": "2026-12-21T12:00:00.000Z",
  "summary": {
    "ordersPlaced": 12,
    "completedOrders": 7,
    "pendingOrders": 1,
    "inProgressOrders": 2,
    "rejectedOrders": 1,
    "cancelledOrders": 1,
    "completedSales": 9750,
    "averageCompletedOrderValue": 1392.86
  },
  "topItems": [
    { "name": "Cappuccino", "category": "Coffee", "quantity": 8, "lineValueBeforeOrderDiscounts": 5200 }
  ]
}
```

## Metric rules

- `ordersPlaced` counts every Café order in the selected period, including pending, rejected, and cancelled orders.
- Status counts are separate. `inProgressOrders` includes `ACCEPTED`, `PREPARING`, and `READY`.
- `completedSales` sums saved `cafe_orders.total_amount` only for `COMPLETED` orders. It is an order-total metric, not evidence of payment settlement.
- `averageCompletedOrderValue` divides that saved completed-order total by the completed-order count and rounds to two decimal places. It is zero when there are no completed orders.
- `topItems` includes quantities and saved order-item line values from completed orders only. `lineValueBeforeOrderDiscounts` is an item snapshot subtotal and is explicitly not net sales; the existing schema does not allocate order-level discounts to individual items.
- The response contains no customer-identifying information and returns at most ten item rows.

The Staff web client builds its CSV from this authorized response; it does not request the Admin export or recalculate backend totals.
