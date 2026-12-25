# TableTurn Restaurant — Flutter App

Proper Flutter (Material 3) staff app for TableTurn QR ordering.
Backend: https://tableturn.karanrajbhar.in (configurable in Settings).

## Install
1. `tableturn-restaurant.apk` phone me bhejo (WhatsApp/USB).
2. File tap karo -> "Allow install from this source" -> Allow -> Install.
3. Home screen par orange TableTurn icon milega.
- Android 7+ (API 24), arm64 phones (sab modern phones). Size ~46 MB.

## Demo login
- `admin@tableturn.demo` / `demo1234` (sab kuch)
- `kitchen@tableturn.demo`, `waiter@tableturn.demo`, `cashier@tableturn.demo`
  — same password, role ke hisaab se buttons dikhte hain.

## Features
- Splash + staff login (token save, auto-login)
- Dashboard: aaj ki kamai, cash/online, avg bill, occupied tables,
  new/cooking/ready counts, live orders, top items
- Kitchen board: live KOT (socket.io + 5s polling), Accept -> Preparing
  -> Ready -> Served, cancel, item notes
- Tables: free/occupied grid, running total, table detail, GST bill
  (CGST/SGST), cash payment
- Table QR: permanent per-table QR, share image, A4 print sheet,
  manual QR change (admin)
- Menu: search, categories, veg dots, availability toggle, add/edit (admin)
- Settings: server URL, logout. Offline banner, pull-to-refresh.

## Rebuild
Normal machine: `flutter build apk --release`
Is sandbox me Gradle daemon nahi chalta, manual script:
`./build-apk-manual.sh` -> `~/workspace/your_files/tableturn-restaurant.apk`
Native plugins ki jagah own platform channels (lib/platform.dart).
