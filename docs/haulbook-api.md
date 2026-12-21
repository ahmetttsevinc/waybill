# Haulbook, the simulated booking system

`src/engine/haulbook/mock.ts` behaves like an old transport system.

| Request | Answer |
|---|---|
| `GET /accounts?query=` | Accounts whose name contains the text |
| `GET /bookings?account_id=&pickup_date=` | Bookings for one account and day |
| `POST /bookings` | `201` with a booking number, or `400` with the field that is wrong |

- `POST /bookings` has no duplicate protection. Sending the same booking twice creates two trucks.
- `503` means the booking may or may not have been saved.
- `429` includes `Retry-After`, and nothing was saved.
