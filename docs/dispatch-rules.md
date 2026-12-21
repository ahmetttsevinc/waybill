# Dispatch rules

Every rule is a plain function in `src/engine/rules/rules.ts`. No model is involved.

1. The sender must match exactly one customer account, and that account must be active. Accounts on credit hold or inactive go to the senior dispatcher.
2. A booking needs pickup and delivery address and date, cargo, pallet count and gross weight. Delivery cannot be before pickup, and pickup cannot be in the past.
3. Missing or conflicting details are never guessed. The customer gets a question, or a dispatcher confirms.
4. One truck carries up to 24,000 kg gross. Anything heavier goes to the senior dispatcher.
5. Dangerous goods wording blocks a booking if either the keyword scan or the reading finds it.
6. The same route, date and cargo is never booked twice.
7. Driver notes and customer references are carried into the booking.
