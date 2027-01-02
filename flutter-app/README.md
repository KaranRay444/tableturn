# TableTurn — Restaurant App

Flutter (Material 3) staff app for TableTurn QR ordering, kitchen display
and billing. Backend: https://tableturn.karanrajbhar.in (configurable in
Settings).

## Features
- Staff login by role: admin (owner), waiter, kitchen, cashier
- Dashboard: today's revenue, cash/online split, average bill, occupied
  tables, live order counts, top items
- Kitchen board: live orders with sound alerts, Accept → Preparing →
  Ready → Served, cancel with reason, item notes
- Tables: free/occupied grid with capacity and section, running totals,
  GST bill (CGST/SGST), split bill, cash/UPI/card collection, UPI payment
  claim verification, device join Allow/Reject
- Table QR: permanent per-table QR codes, share and print sheets
- Menu: search, categories, veg/non-veg marks, availability, add/edit
- Reports, printing settings, receipt share, themes, and English / Hindi /
  Hinglish language options (English by default)

## Build
Release builds are signed with the upload keystore supplied through
environment variables (`KEYSTORE_PATH`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`,
`KEY_PASSWORD`) — see the CI workflow. Never commit a keystore or its
passwords to git.

```
flutter pub get
flutter test
flutter build apk --release
```

Privacy policy: https://tableturn.karanrajbhar.in/privacy
