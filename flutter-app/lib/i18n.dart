import 'package:flutter/foundation.dart';

import 'platform.dart';

/// App language: English (default), Hindi (Devanagari), Hinglish.
/// Persisted in the same platform storage as the session (SharedPreferences
/// on Android) — no extra plugin dependency. Menu item names, categories
/// and restaurant name are user data and are never translated.
enum AppLang { en, hi, hinglish }

class L {
  static final ValueNotifier<AppLang> lang = ValueNotifier(AppLang.en);

  static Future<void> load() async {
    final saved = await Platform.storageGet('lang');
    lang.value = switch (saved) {
      'hi' => AppLang.hi,
      'hinglish' => AppLang.hinglish,
      _ => AppLang.en, // default English
    };
  }

  static Future<void> set(AppLang next) async {
    lang.value = next;
    await Platform.storageSet('lang', next.name);
  }

  /// Translate [key]; unknown keys return the key itself (visible in QA).
  static String t(String key) {
    final entry = _strings[key];
    if (entry == null) return key;
    return switch (lang.value) {
      AppLang.en => entry.$1,
      AppLang.hi => entry.$2,
      AppLang.hinglish => entry.$3,
    };
  }

  /// Translate with {name} placeholders filled from [args].
  static String f(String key, Map<String, Object?> args) {
    var out = t(key);
    args.forEach((k, v) => out = out.replaceAll('{$k}', '${v ?? ''}'));
    return out;
  }

  static String status(String status) => switch (status) {
        'placed' => t('stPlaced'),
        'accepted' => t('stAccepted'),
        'preparing' => t('stPreparing'),
        'ready' => t('stReady'),
        'served' => t('stServed'),
        'billed' => t('stBilled'),
        'paid' => t('stPaid'),
        'cancelled' => t('stCancelled'),
        _ => status,
      };

  /// Test hook: every key must have all three languages filled.
  static Iterable<String> get allKeys => _strings.keys;
  static bool complete(String key) {
    final e = _strings[key];
    return e != null && e.$1.isNotEmpty && e.$2.isNotEmpty && e.$3.isNotEmpty;
  }
}

/// (English, Hindi, Hinglish) — completeness by construction: a key cannot
/// exist without all three strings.
const Map<String, (String, String, String)> _strings = {
  // Nav / common
  'home': ('Home', 'होम', 'Home'),
  'kitchen': ('Kitchen', 'किचन', 'Kitchen'),
  'tables': ('Tables', 'टेबल', 'Tables'),
  'menu': ('Menu', 'मेन्यू', 'Menu'),
  'settings': ('Settings', 'सेटिंग्स', 'Settings'),
  'qr': ('QR', 'QR', 'QR'),
  'cancel': ('Cancel', 'रद्द करें', 'Cancel'),
  'back': ('Back', 'वापस', 'Wapas'),
  'no': ('No', 'नहीं', 'Nahi'),
  'yes': ('Yes', 'हाँ', 'Ha'),
  'save': ('Save', 'सेव करें', 'Save karo'),
  'add': ('Add', 'जोड़ें', 'Add'),
  'retry': ('Try again', 'फिर कोशिश करें', 'Dobara try karo'),
  'offline': (
    'Offline — no connection to internet/server',
    'ऑफ़लाइन — इंटरनेट/सर्वर से कनेक्शन नहीं है',
    'Offline — internet/server se connection nahi hai',
  ),
  'table': ('Table', 'टेबल', 'Table'),
  'total': ('Total', 'कुल', 'Total'),
  'subtotal': ('Subtotal', 'उप-कुल', 'Subtotal'),
  'role': ('Role', 'रोल', 'Role'),
  'staffApp': ('TableTurn staff', 'TableTurn स्टाफ़', 'TableTurn staff'),
  'justNow': ('just now', 'अभी-अभी', 'abhi-abhi'),
  'minAgo': ('{n} min ago', '{n} मिनट पहले', '{n} min pehle'),
  'hourAgo': ('{h}h {m}m ago', '{h}घं {m}मि पहले', '{h}h {m}m pehle'),
  'dayAgo': ('{n}d ago', '{n} दिन पहले', '{n}d pehle'),
  'note': ('Note', 'नोट', 'Note'),
  'language': ('Language', 'भाषा', 'Language'),
  'languageSub': (
    'App language — menu item names stay as they are',
    'ऐप की भाषा — मेन्यू आइटम के नाम वैसे ही रहेंगे',
    'App ki language — menu item ke naam waise hi rahenge',
  ),
  // Status
  'stPlaced': ('New order', 'नया ऑर्डर', 'Naya order'),
  'stAccepted': ('Accepted', 'स्वीकारा', 'Accept ho gaya'),
  'stPreparing': ('Preparing', 'बन रहा है', 'Ban raha hai'),
  'stReady': ('Ready', 'तैयार', 'Ready'),
  'stServed': ('Served', 'परोसा गया', 'Serve ho gaya'),
  'stBilled': ('Billed', 'बिल बना', 'Bill bana'),
  'stPaid': ('Paid', 'भुगतान हुआ', 'Paid'),
  'stCancelled': ('Cancelled', 'रद्द', 'Cancel'),
  // Login
  'goodFood': ('Good food, ', 'अच्छा खाना, ', 'Good food, '),
  'madeFresh': ('made fresh', 'ताज़ा बना', 'made fresh'),
  'staffAppSub': (
    'Restaurant staff app — kitchen, tables, billing',
    'रेस्टोरेंट स्टाफ़ ऐप — किचन, टेबल, बिलिंग',
    'Restaurant staff app — kitchen, tables, billing',
  ),
  'staffLogin': ('Staff login', 'स्टाफ़ लॉगिन', 'Staff login'),
  'loginSub': (
    'Enter your restaurant email and password.',
    'अपने रेस्टोरेंट का ईमेल और पासवर्ड डालें।',
    'Apne restaurant ka email aur password daalo.',
  ),
  'email': ('Email', 'ईमेल', 'Email'),
  'password': ('Password', 'पासवर्ड', 'Password'),
  'loginBtn': ('Login', 'लॉगिन करें', 'Login karo'),
  'loginBoth': (
    'Enter both email and password.',
    'ईमेल और पासवर्ड दोनों भरें।',
    'Email aur password dono bharo.',
  ),
  // Dashboard
  'hiName': ('Hi, {name}', 'नमस्ते, {name}', 'Hi, {name}'),
  'todayEarning': ('Today\'s earnings', 'आज की कमाई', 'Aaj ki kamai'),
  'billsPaid': ('{n} bills paid', '{n} बिल paid', '{n} bills paid'),
  'cashAmt': ('Cash {amt}', 'कैश {amt}', 'Cash {amt}'),
  'onlineAmt': ('Online {amt}', 'ऑनलाइन {amt}', 'Online {amt}'),
  'avgBill': ('Avg bill {amt}', 'औसत बिल {amt}', 'Avg bill {amt}'),
  'tablesOccupied': ('Tables occupied', 'टेबल भरी हुई', 'Tables occupied'),
  'newOrders': ('New orders', 'नए ऑर्डर', 'New orders'),
  'cookingNow': (
    'Cooking in kitchen',
    'किचन में बन रहा',
    'Kitchen me ban raha',
  ),
  'readyToServe': ('Ready to serve', 'परोसने के लिए तैयार', 'Ready to serve'),
  'liveOrders': ('Live orders, ', 'लाइव ऑर्डर, ', 'Live orders, '),
  'rightNow': ('right now', 'अभी के', 'abhi ke'),
  'noLiveOrder': (
    'No live orders yet',
    'अभी कोई लाइव ऑर्डर नहीं',
    'Abhi koi live order nahi',
  ),
  'noLiveOrderSub': (
    'When a guest scans the QR and orders, it will show here live.',
    'गेस्ट QR स्कैन करके ऑर्डर करेगा तो यहाँ लाइव दिखेगा।',
    'Guest QR scan karke order karega to yahan live dikhega.',
  ),
  'topItems': (
    'Today\'s top items, ',
    'आज के टॉप आइटम, ',
    'Aaj ke top items, ',
  ),
  'bestSellers': ('best sellers', 'बेस्ट सेलर', 'best sellers'),
  'sold': ('{n} sold', '{n} बिके', '{n} sold'),
  // Kitchen
  'kitchenBoard': ('Kitchen board', 'किचन बोर्ड', 'Kitchen board'),
  'liveRunning': (
    '{n} live orders running',
    '{n} लाइव ऑर्डर चल रहे हैं',
    '{n} live order chal rahe hain',
  ),
  'freshOrders': ('Fresh orders, ', 'ताज़े ऑर्डर, ', 'Fresh orders, '),
  'hotHot': ('hot & fresh', 'गरम-गरम', 'garam garam'),
  'all': ('All', 'सभी', 'Sab'),
  'newFilter': ('New', 'नए', 'New'),
  'cookingFilter': ('Cooking', 'बन रहा', 'Ban raha'),
  'readyFilter': ('Ready', 'तैयार', 'Ready'),
  'kitchenEmpty': ('Kitchen is empty', 'किचन खाली है', 'Kitchen khaali hai'),
  'kitchenEmptySub': (
    'A new order will appear here as a KOT card. Pull down to refresh.',
    'नया ऑर्डर आते ही यहाँ KOT कार्ड बन जाएगा। नीचे खींचकर रिफ्रेश भी कर सकते हैं।',
    'Naya order aate hi yahan KOT card ban jayega. Neeche kheench ke refresh bhi kar sakte ho.',
  ),
  'acceptBtn': ('Accept', 'स्वीकारें', 'Accept karo'),
  'startCooking': ('Start cooking', 'बनाना शुरू करें', 'Banana shuru'),
  'readyBtn': ('Ready', 'तैयार है', 'Ready hai'),
  'servedBtn': ('Served', 'परोस दिया', 'Serve ho gaya'),
  'otherRole': (
    '{action} — another role will do it',
    '{action} — दूसरा रोल करेगा',
    '{action} — dusra role karega',
  ),
  'orderAccepted': (
    'Order accepted',
    'ऑर्डर स्वीकारा गया',
    'Order accept ho gaya',
  ),
  // Cancel order
  'cancelOrderTitle': ('Cancel order', 'ऑर्डर रद्द करें', 'Order cancel karo'),
  'cancelReasonAsk': (
    'Please pick a reason — the customer will see it too and it stays in the day summary.',
    'कारण ज़रूर चुनें — ग्राहक को भी यही दिखेगा और डे समरी में रिकॉर्ड रहेगा।',
    'Reason zaroor chuno — customer ko bhi yahi dikhega aur day summary me record rahega.',
  ),
  'cancelOtherHint': ('Write the reason…', 'कारण लिखें…', 'Reason likho…'),
  'cancelOtherLabel': (
    'If Other, write it',
    'Other है तो लिखें',
    'Other hai to likho',
  ),
  'cancelConfirm': (
    'Cancel this order',
    'ऑर्डर रद्द करें',
    'Order cancel karo',
  ),
  'cancelDone': (
    'Order cancelled — reason recorded',
    'ऑर्डर रद्द हो गया — कारण रिकॉर्ड कर लिया',
    'Order cancel ho gaya — reason record kar liya',
  ),
  'cr1': (
    'Customer changed mind',
    'ग्राहक ने मना किया',
    'Customer ne mana kiya',
  ),
  'cr2': (
    'Item out of stock',
    'आइटम स्टॉक में नहीं है',
    'Item out of stock hai',
  ),
  'cr3': ('Wrong order was made', 'गलत ऑर्डर बन गया', 'Galat order ban gaya'),
  'cr4': (
    'Taking too long',
    'ज़्यादा समय लग रहा था',
    'Zyada time lag raha tha',
  ),
  'cr5': ('Other', 'अन्य', 'Other'),
  // Tables
  'occupiedFree': (
    '{occ} occupied  •  {free} free',
    '{occ} भरी  •  {free} खाली',
    '{occ} occupied  •  {free} free',
  ),
  'pickTable': ('Pick a table, ', 'टेबल चुनें, ', 'Pick a table, '),
  'liveStatus': ('live status', 'लाइव स्टेटस', 'live status'),
  'occupied': ('Occupied', 'भरी हुई', 'Occupied'),
  'free': ('Free', 'खाली', 'Free'),
  'liveOrdersCount': ('{n} live orders', '{n} लाइव ऑर्डर', '{n} live orders'),
  'readyCount': (
    '{n} ready to serve',
    '{n} परोसने को तैयार',
    '{n} ready to serve',
  ),
  'waitingQr': (
    'Waiting for QR scan',
    'QR स्कैन का इंतज़ार',
    'QR scan ka wait kar raha hai',
  ),
  'billPaid': ('Bill paid', 'बिल paid', 'Bill paid'),
  'billPending': (
    'Bill made — payment pending',
    'बिल बना है — भुगतान बाकी',
    'Bill bana hai — payment baki',
  ),
  'addTableTitle': ('Add a new table', 'नई टेबल जोड़ें', 'Nayi table add karo'),
  'tableLabelHint': (
    'Table label (e.g. T9)',
    'टेबल लेबल (जैसे T9)',
    'Table label (jaise T9)',
  ),
  'tableAdded': (
    'Table {label} added, QR is in the QR tab.',
    'टेबल {label} जुड़ गई, QR टैब में QR मिलेगा।',
    'Table {label} add ho gayi, QR tab me QR mil jayega.',
  ),
  'tableLive': ('live', 'लाइव है', 'live hai'),
  'tableFree': ('free', 'खाली है', 'free hai'),
  'tableFreeTitle': ('Table is free', 'टेबल खाली है', 'Table free hai'),
  'tableFreeSub': (
    'When a guest scans the table QR and orders, the session will open here.',
    'गेस्ट टेबल का QR स्कैन करके ऑर्डर करेगा तो सेशन यहाँ खुल जाएगा।',
    'Guest table ka QR scan karke order karega to session yahan khul jayega.',
  ),
  'ordersOfTable': ('Orders, ', 'ऑर्डर, ', 'Orders, '),
  'ofThisTable': ('of this table', 'इस टेबल के', 'is table ke'),
  'runningTotal': ('Running total', 'चल रहा कुल', 'Running total'),
  'makeBill': (
    'Make GST bill (when all served)',
    'GST बिल बनाएँ (सब परोसने पर)',
    'GST bill banao (sab served hone par)',
  ),
  'collectPayment': ('Collect payment', 'भुगतान लें', 'Payment collect karo'),
  'billMade': ('Bill created.', 'बिल बन गया।', 'Bill ban gaya.'),
  'gstBill': ('GST Bill', 'GST बिल', 'GST Bill'),
  'paidVia': ('Paid via {method}', '{method} से paid', 'Paid via {method}'),
  'receiptViewShare': (
    'View / share receipt',
    'रसीद देखें / शेयर करें',
    'Receipt dekho / Share karo',
  ),
  'paymentDone': ('Payment done', 'भुगतान हो गया', 'Payment ho gaya'),
  'tableFreeAmt': (
    'Table is free  •  {amt}',
    'टेबल खाली है  •  {amt}',
    'Table free hai  •  {amt}',
  ),
  // Payment collect
  'payUpi': ('UPI received', 'UPI मिला', 'UPI mila'),
  'payCash': ('Cash received', 'कैश मिला', 'Cash mila'),
  'payCard': ('Card received', 'कार्ड मिला', 'Card mila'),
  'payConfirmTitle': (
    'Confirm {method} payment?',
    '{method} भुगतान पक्का करें?',
    '{method} payment confirm?',
  ),
  'payConfirmBody': (
    'Received {amt} via {method}? Bill will be marked paid and the table freed.',
    '{method} से {amt} मिल गया? बिल paid हो जाएगा और टेबल खाली हो जाएगी।',
    '{amt} {method} mil gaya? Bill paid mark ho jayega aur table free ho jayegi.',
  ),
  'yesReceived': ('Yes, received', 'हाँ, मिल गया', 'Ha, mil gaya'),
  'utrHint': (
    'UTR (optional, 12 digits)',
    'UTR (वैकल्पिक, 12 अंक)',
    'UTR (optional, 12 digit)',
  ),
  'claimsTitle': (
    'Payment claims to verify',
    'जाँचने वाले भुगतान दावे',
    'Payment claim verify karo',
  ),
  'claimsSub': (
    'Guest says paid — check and confirm or reject',
    'गेस्ट कह रहा है paid — जाँचकर पक्का करें या मना करें',
    'Guest bol raha hai paid — check karke confirm ya reject karo',
  ),
  'claimConfirm': ('Confirm', 'पक्का करें', 'Confirm'),
  'claimReject': ('Reject', 'मना करें', 'Reject'),
  'rejectTitle': (
    'Reject payment claim?',
    'भुगतान दावा मना करें?',
    'Payment claim reject karein?',
  ),
  'rejectNotReceived': (
    'Money not received',
    'पैसे नहीं मिले',
    'Paisa nahi mila',
  ),
  'rejectWrongAmount': ('Wrong amount', 'गलत रकम', 'Galat amount'),
  'claimRejected': (
    'Claim rejected — guest told to re-check',
    'दावा मना किया — गेस्ट को फिर जाँचने को कहा',
    'Claim reject ho gaya — guest ko dobara check karne ko bola',
  ),
  'claimConfirmed': (
    'Payment confirmed',
    'भुगतान पक्का हुआ',
    'Payment confirm ho gaya',
  ),
  'claimedAt': ('claimed {when}', 'दावा {when}', 'claim {when}'),
  'smsEvidence': (
    'Bank SMS received (unmatched)',
    'बैंक SMS मिला (मैच नहीं हुआ)',
    'Bank SMS aaya (match nahi hua)',
  ),
  // Anti-mischief
  'allowDevice': (
    'Allow new device',
    'नया डिवाइस allow करें',
    'Allow new device',
  ),
  'allowDeviceDone': (
    'New device can join for 5 minutes',
    'नया डिवाइस 5 मिनट में जुड़ सकता है',
    'Naya device 5 minute me join kar sakta hai',
  ),
  'openTable': ('Open table', 'टेबल खोलें', 'Table open karo'),
  'tablePin': ('Table PIN', 'टेबल PIN', 'Table PIN'),
  'pinMode': ('Table PIN mode', 'टेबल PIN मोड', 'Table PIN mode'),
  'pinModeSub': (
    'Guest needs the table PIN once to order (admin)',
    'गेस्ट को ऑर्डर के लिए एक बार टेबल PIN चाहिए (admin)',
    'Guest ko order ke liye ek baar table PIN chahiye (admin)',
  ),
  'devicesJoined': (
    '{n} device(s) joined',
    '{n} डिवाइस जुड़े',
    '{n} device joined',
  ),
  'pendingDevices': (
    '{n} waiting to join',
    '{n} जुड़ने का इंतज़ार',
    '{n} join ka wait kar raha hai',
  ),
  'closeKick': (
    'Close / kick table',
    'टेबल बंद / kick करें',
    'Table close / kick karo',
  ),
  'closeKickTitle': (
    'Close this table?',
    'यह टेबल बंद करें?',
    'Ye table close karein?',
  ),
  'closeKickBody': (
    'Session will end, pending orders cancel, table becomes free. Use for fake/mischief sessions.',
    'सेशन खत्म होगा, बचे ऑर्डर रद्द होंगे, टेबल खाली हो जाएगी। फेक/शरारत वाले सेशन के लिए इस्तेमाल करें।',
    'Session khatm hoga, bache order cancel honge, table free ho jayegi. Fake/mischief session ke liye use karo.',
  ),
  'closeKickDone': (
    'Table closed and freed',
    'टेबल बंद और खाली हो गई',
    'Table close ho gayi, free hai',
  ),
  'regenPin': ('New PIN', 'नया PIN', 'Naya PIN'),
  // Open/close + subscription
  'restOpen': ('Restaurant open', 'रेस्टोरेंट खुला है', 'Restaurant open hai'),
  'restClosed': (
    'Restaurant closed',
    'रेस्टोरेंट बंद है',
    'Restaurant band hai',
  ),
  'restClosedSub': (
    'New orders/sessions are stopped. Existing tables can still bill & pay.',
    'नए ऑर्डर/सेशन बंद हैं। मौजूदा टेबल का बिल व भुगतान चल सकता है।',
    'Naye order/session band hain. Existing table ka bill/payment chal sakta hai.',
  ),
  'openCloseToggleSub': (
    'Admin: open/close for new guest orders',
    'Admin: नए गेस्ट ऑर्डर के लिए खोलें/बंद करें',
    'Admin: naye guest order ke liye open/close karo',
  ),
  'hoursNote': (
    'Timing note (e.g. 11 AM – 11 PM)',
    'समय नोट (जैसे 11 AM – 11 PM)',
    'Timing note (jaise 11 AM – 11 PM)',
  ),
  'subscription': ('Subscription', 'सब्सक्रिप्शन', 'Subscription'),
  // Menu
  'itemsCats': (
    '{n} items  •  {c} categories',
    '{n} आइटम  •  {c} कैटेगरी',
    '{n} items  •  {c} categories',
  ),
  'searchMenu': ('Search the menu…', 'मेन्यू खोजें…', 'Menu search karo…'),
  'onlyAvailable': (
    'Showing only available items',
    'सिर्फ़ उपलब्ध आइटम दिख रहे हैं',
    'Sirf available items dikh rahe hain',
  ),
  'noItemFound': ('No item found', 'कोई आइटम नहीं मिला', 'Koi item nahi mila'),
  'noItemSub': (
    'Try another search or category.',
    'खोज या कैटेगरी बदलकर देखें।',
    'Search ya category badal ke dekho.',
  ),
  'available': ('Available', 'उपलब्ध', 'Available'),
  'unavailable': ('Unavailable', 'बंद है', 'Band hai'),
  'itemName': ('Item name', 'आइटम का नाम', 'Item name'),
  'descOptional': (
    'Description (optional)',
    'विवरण (वैकल्पिक)',
    'Description (optional)',
  ),
  'photoUrl': (
    'Photo URL (optional, https://…)',
    'फोटो URL (वैकल्पिक, https://…)',
    'Photo URL (optional, https://…)',
  ),
  'uploadPhoto': (
    'Upload photo (HD)',
    'फोटो अपलोड करें (HD)',
    'Photo upload karo (HD)',
  ),
  'photoUploaded': (
    'Photo selected — save to apply',
    'फोटो चुन ली — सेव करें',
    'Photo select ho gayi — save karo',
  ),
  'price': ('Price', 'कीमत', 'Price'),
  'category': ('Category', 'कैटेगरी', 'Category'),
  'chooseCategory': ('Choose category', 'कैटेगरी चुनें', 'Category chuno'),
  'veg': ('Veg', 'शाकाहारी', 'Veg'),
  'nonVeg': ('Non-veg', 'मांसाहारी', 'Non-veg'),
  'addItemBtn': ('Add', 'जोड़ें', 'Add karo'),
  'pickPlate': ('Pick your plate, ', 'अपनी प्लेट चुनें, ', 'Pick your plate, '),
  'newItem': ('new item', 'नया आइटम', 'naya item'),
  'editItem': ('Edit item, ', 'आइटम बदलें, ', 'Item edit, '),
  'changeDetails': ('change details', 'विवरण बदलें', 'details badlo'),
  'namePriceError': (
    'Enter name and a valid price.',
    'नाम और सही कीमत भरें।',
    'Name aur sahi price bharo.',
  ),
  'addedToMenu': (
    'Added to your menu',
    'मेन्यू में जुड़ गया',
    'Menu me add ho gaya',
  ),
  'savedMenu': ('Menu saved', 'मेन्यू सेव हुआ', 'Menu save ho gaya'),
  // QR
  'qrTitle': ('Table QR codes', 'टेबल QR कोड', 'Table QR codes'),
  'qrSub': (
    '{n} tables\' permanent QR',
    '{n} टेबल के permanent QR',
    '{n} tables ke permanent QR',
  ),
  'scanOrder': (
    'Scan to order',
    'स्कैन करके ऑर्डर करें',
    'Scan karo, order karo',
  ),
  'sharePrint': ('Share / Print', 'शेयर / प्रिंट', 'Share / Print'),
  'printAllQr': ('Print all QR', 'सभी QR प्रिंट करें', 'Sab QR print'),
  'qrChange': ('Change QR', 'QR बदलें', 'QR change'),
  'qrChangeTitle': (
    'Change QR for Table {label}?',
    'टेबल {label} का QR बदलें?',
    'Table {label} ka QR change karein?',
  ),
  'qrChangeBody': (
    'Old printed QR will stop working at once. Print the new one after changing.',
    'पुराना प्रिंट QR तुरंत बंद हो जाएगा। बदलने के बाद नया प्रिंट करें।',
    'Purana print QR turant band ho jayega. Change ke baad naya print karo.',
  ),
  'yesChange': ('Yes, change', 'हाँ, बदलें', 'Ha, change karo'),
  'qrChanged': (
    'QR changed. Print the new QR.',
    'QR बदल गया। नया QR प्रिंट करें।',
    'QR change ho gaya. Naya QR print kar lo.',
  ),
  'shareFailed': (
    'Share failed: {e}',
    'शेयर नहीं हुआ: {e}',
    'Share nahi hua: {e}',
  ),
  'printFailed': (
    'Print failed: {e}',
    'प्रिंट नहीं हुआ: {e}',
    'Print nahi hua: {e}',
  ),
  'qrInfo': (
    'Every table has its own permanent QR. Print and stick it on the table — the same QR works after billing too. Change it only if leaked/misused.',
    'हर टेबल का अपना permanent QR है। प्रिंट करके टेबल पर चिपका दें — बिल के बाद भी वही QR चलेगा। सिर्फ़ leak/misuse पर बदलें।',
    'Har table ka apna permanent QR hai. Print karke table par chipka do — bill ke baad bhi wahi QR chalega. QR sirf tab change karo jab leak/misuse ho.',
  ),
  // Settings
  'settingsSub': (
    'Account and server',
    'अकाउंट और सर्वर',
    'Account aur server',
  ),
  'yourPlace': ('Your place, ', 'आपकी जगह, ', 'Your place, '),
  'yourRules': ('your rules', 'आपके नियम', 'your rules'),
  'serverUrl': ('Server URL', 'सर्वर URL', 'Server URL'),
  'serverUrlSub': (
    'TableTurn backend address. Default is the live server.',
    'TableTurn बैकएंड का पता। Default live सर्वर है।',
    'TableTurn backend ka address. Default live server hai.',
  ),
  'serverSaved': (
    'Server URL saved: {url}',
    'सर्वर URL सेव हुआ: {url}',
    'Server URL save ho gaya: {url}',
  ),
  'logout': ('Logout', 'लॉगआउट', 'Logout'),
  'settingsFoot': (
    'Buttons show by role. Forgot password? Ask the owner to reset it.',
    'बटन रोल के हिसाब से दिखते हैं। पासवर्ड भूल गए तो owner से reset करवाएँ।',
    'Role ke hisaab se buttons dikhte hain. Password bhool jao to owner se reset karwao.',
  ),
  // Receipt
  'paymentSuccessful': (
    'Payment successful, ',
    'भुगतान सफल, ',
    'Payment successful, ',
  ),
  'billWord': ('Bill, ', 'बिल, ', 'Bill, '),
  'receiptWord': ('receipt', 'रसीद', 'receipt'),
  'shareBill': ('Share bill', 'बिल शेयर करें', 'Share bill'),
  'sharing': ('Sharing…', 'शेयर हो रहा है…', 'Share ho raha hai…'),
  'receiptImageFailed': (
    'Receipt image could not be made',
    'रसीद इमेज नहीं बन सकी',
    'Receipt image nahi bani',
  ),
  'receiptNoItems': (
    'Item details are not available on this device.',
    'आइटम विवरण इस डिवाइस पर उपलब्ध नहीं है।',
    'Item details is device par available nahi hain.',
  ),
  'receiptPrintNote': (
    'For direct 58/80mm thermal printing a printer package/setup is needed — for now share the bill image and print from a printer app.',
    '58/80mm थर्मल प्रिंटर से सीधे प्रिंट के लिए प्रिंटर सेटअप चाहिए — अभी बिल इमेज शेयर करके प्रिंटर ऐप से प्रिंट करें।',
    'Thermal printer (58/80mm) se direct print ke liye printer package/setup chahiye — abhi bill image share karke printer app se print kar sakte ho.',
  ),

  // Malik dashboard + reports (v1.3.0)
  'malikDash': ('Owner dashboard, ', 'मालिक डैशबोर्ड, ', 'Malik dashboard, '),
  'monthSale': ('This month', 'इस महीने', 'Is mahine'),
  'monthSaleSub': (
    '{b} bills  •  {o} orders',
    '{b} बिल  •  {o} ऑर्डर',
    '{b} bills  •  {o} orders'
  ),
  'pendingOrders': ('Pending orders', 'बचे हुए ऑर्डर', 'Pending orders'),
  'claimsWaiting': (
    'Payment claims waiting',
    'भुगतान दावे इंतज़ार में',
    'Payment claims waiting'
  ),
  'last7Days': ('Last 7 days, ', 'पिछले 7 दिन, ', 'Pichhle 7 din, '),
  'salesWord': ('sales', 'बिक्री', 'sale'),
  'setupChecklist': (
    'Setup checklist, ',
    'सेटअप चेकलिस्ट, ',
    'Setup checklist, '
  ),
  'setupLeft': ('{n} left', '{n} बचे हैं', '{n} bache hain'),
  'setupDone': ('all done', 'सब हो गया', 'sab ho gaya'),
  'chkTables': ('Tables added', 'टेबल जुड़ी हैं', 'Tables added'),
  'chkMenu': ('Menu items added', 'मेन्यू आइटम जुड़े हैं', 'Menu items added'),
  'chkUpi': (
    'UPI ID set for payments',
    'भुगतान के लिए UPI ID सेट है',
    'Payment ke liye UPI ID set hai'
  ),
  'chkBranding': (
    'Logo / footer / GSTIN on receipt',
    'रसीद पर लोगो / फुटर / GSTIN',
    'Receipt par logo / footer / GSTIN'
  ),
  'chkStaff': (
    'Staff logins added',
    'स्टाफ़ लॉगिन जुड़े हैं',
    'Staff logins added'
  ),
  'chkOpen': (
    'Restaurant marked open',
    'रेस्टोरेंट खुला मार्क है',
    'Restaurant open mark hai'
  ),
  'reports': ('Reports', 'रिपोर्ट', 'Reports'),
  'reportsSub': (
    'Sales by date range + CSV',
    'तारीख़ के हिसाब से बिक्री + CSV',
    'Date range se sale + CSV'
  ),
  'rangeToday': ('Today', 'आज', 'Aaj'),
  'range7': ('7 days', '7 दिन', '7 din'),
  'range30': ('30 days', '30 दिन', '30 din'),
  'rangeCustom': ('Custom', 'अपनी तारीख़', 'Custom'),
  'pickFrom': ('From date', 'शुरू तारीख़', 'From date'),
  'pickTo': ('To date', 'आख़िरी तारीख़', 'To date'),
  'totalSale': ('Total sale', 'कुल बिक्री', 'Total sale'),
  'ordersWord': ('orders', 'ऑर्डर', 'orders'),
  'gstWord': ('GST', 'GST', 'GST'),
  'dailySale': ('Day by day', 'दिन-ब-दिन', 'Din-ba-din'),
  'cancelledWord': ('Cancelled orders', 'रद्द ऑर्डर', 'Cancelled orders'),
  'shareCsv': ('Share CSV', 'CSV शेयर करें', 'CSV share karo'),
  'noSaleRange': (
    'No sales in this range yet.',
    'इस अवधि में अभी बिक्री नहीं।',
    'Is range me abhi sale nahi.'
  ),
  'subStatus': ('Plan status', 'प्लान स्टेटस', 'Plan status'),
  'subRenewal': ('Renewal {date}', 'रिन्यूअल {date}', 'Renewal {date}'),
  'subAmount': ('{amt}/month', '{amt}/महीना', '{amt}/mahina'),
  'subFree': (
    'No amount set (free/trial)',
    'रकम सेट नहीं (free/trial)',
    'Amount set nahi (free/trial)'
  ),
  // Settings v1.3.0
  'appearance': ('Appearance', 'दिखावट', 'Appearance'),
  'appearanceSub': (
    'Theme and accent colour — applies instantly',
    'थीम और रंग — तुरंत लगेगा',
    'Theme aur accent colour — turant lagega'
  ),
  'themeLight': ('Light (cream)', 'हल्का (क्रीम)', 'Light (cream)'),
  'themeDark': ('Dark', 'गहरा', 'Dark'),
  'accentWord': ('Accent colour', 'मुख्य रंग', 'Accent colour'),
  'accentBlack': ('Black', 'काला', 'Black'),
  'accentOrange': ('Orange', 'नारंगी', 'Orange'),
  'accentGreen': ('Green', 'हरा', 'Green'),
  'accentBlue': ('Blue', 'नीला', 'Blue'),
  'soundWord': ('Sounds', 'आवाज़', 'Sound'),
  'soundSub': (
    'Printer, tear and success sounds',
    'प्रिंटर, फाड़ने और सफलता की आवाज़',
    'Printer, tear aur success ki sound'
  ),
  'vibrationWord': ('Vibration', 'वाइब्रेशन', 'Vibration'),
  'vibrationSub': (
    'Small buzz on tear / success',
    'फाड़ने / सफलता पर हल्का buzz',
    'Tear / success par halka buzz'
  ),
  'textSize': ('Text size', 'अक्षर आकार', 'Text size'),
  'textSmall': ('Small', 'छोटा', 'Chhota'),
  'textNormal': ('Normal', 'सामान्य', 'Normal'),
  'textLarge': ('Large', 'बड़ा', 'Bada'),
  'profileWord': ('Profile', 'प्रोफ़ाइल', 'Profile'),
  'upiSettings': ('UPI & payments', 'UPI और भुगतान', 'UPI & payments'),
  'upiSettingsSub': (
    'Customer UPI money goes to this ID',
    'ग्राहक का UPI पैसा इस ID पर जाएगा',
    'Customer ka UPI paisa is ID par jayega'
  ),
  'upiIdHint': (
    'UPI ID (e.g. name@okhdfcbank)',
    'UPI ID (जैसे name@okhdfcbank)',
    'UPI ID (jaise name@okhdfcbank)'
  ),
  'acceptUpi': ('Accept UPI', 'UPI लें', 'UPI accept karo'),
  'acceptCash': ('Accept cash', 'कैश लें', 'Cash accept karo'),
  'acceptCard': ('Accept card', 'कार्ड लें', 'Card accept karo'),
  'upiNotSet': (
    'UPI not set — customers cannot pay by UPI yet',
    'UPI सेट नहीं — ग्राहक अभी UPI से नहीं दे सकता',
    'UPI set nahi — customer abhi UPI se nahi de sakta'
  ),
  'upiSaved': (
    'Payment settings saved',
    'भुगतान सेटिंग सेव हुई',
    'Payment settings save ho gayi'
  ),
  'brandingWord': ('Receipt branding', 'रसीद ब्रांडिंग', 'Receipt branding'),
  'brandingSub': (
    'Logo, footer line and GSTIN printed on the bill',
    'बिल पर छपने वाला लोगो, फुटर और GSTIN',
    'Bill par chhapne wala logo, footer aur GSTIN'
  ),
  'logoWord': ('Logo', 'लोगो', 'Logo'),
  'changeLogo': ('Change logo', 'लोगो बदलें', 'Logo change karo'),
  'removeLogo': ('Remove logo', 'लोगो हटाएँ', 'Logo hatao'),
  'footerHint': (
    'Receipt footer (e.g. Thank you, visit again!)',
    'रसीद फुटर (जैसे Thank you, visit again!)',
    'Receipt footer (jaise Thank you, visit again!)'
  ),
  'gstinHint': (
    'GSTIN (15 characters)',
    'GSTIN (15 अक्षर)',
    'GSTIN (15 character)'
  ),
  'brandingSaved': (
    'Branding saved',
    'ब्रांडिंग सेव हुई',
    'Branding save ho gayi'
  ),
  'restaurantWord': ('Restaurant', 'रेस्टोरेंट', 'Restaurant'),
  'restNameHint': (
    'Restaurant name',
    'रेस्टोरेंट का नाम',
    'Restaurant ka naam'
  ),
  'gstRateHint': ('GST % (e.g. 5)', 'GST % (जैसे 5)', 'GST % (jaise 5)'),
  'restSaved': (
    'Restaurant settings saved',
    'रेस्टोरेंट सेटिंग सेव हुई',
    'Restaurant settings save ho gayi'
  ),
  'adminOnlyNote': (
    'Only the owner (admin) can change this.',
    'यह सिर्फ़ मालिक (admin) बदल सकता है।',
    'Ye sirf malik (admin) change kar sakta hai.'
  ),
  'helpWord': ('Help', 'मदद', 'Help'),
  'privacyWord': ('Privacy', 'प्राइवेसी', 'Privacy'),
  'termsWord': ('Terms', 'शर्तें', 'Terms'),
  'aboutWord': ('About', 'ऐप के बारे में', 'About'),
  'versionWord': ('Version {v}', 'वर्ज़न {v}', 'Version {v}'),
  'logoutTitle': ('Logout?', 'लॉगआउट करें?', 'Logout karein?'),
  'logoutBody': (
    'You will need email and password to login again.',
    'फिर लॉगिन के लिए ईमेल और पासवर्ड चाहिए होगा।',
    'Dobara login ke liye email aur password chahiye hoga.'
  ),
  // Receipt v1.3.0
  'reprint': ('Re-print receipt', 'रसीद फिर प्रिंट करें', 'Re-print receipt'),
  'tearReceipt': ('Tear receipt', 'रसीद फाड़ें', 'Tear receipt'),
  'receiptReady': ('Receipt ready, ', 'रसीद तैयार, ', 'Receipt ready, '),
  'tearItOff': ('tear it off', 'फाड़ लो', 'tear kar lo'),
  'paidStamp': ('PAID', 'PAID', 'PAID'),
  'printCount': ('Print {n}', 'प्रिंट {n}', 'Print {n}'),
  'reprintReasonTitle': (
    'Re-print reason',
    'फिर प्रिंट का कारण',
    'Re-print reason'
  ),
  'reprintReasonSub': (
    'Why is this bill being printed again?',
    'यह बिल फिर क्यों प्रिंट हो रहा है?',
    'Ye bill dobara kyun print ho raha hai?'
  ),
  'rrCustomer': ('Customer asked', 'ग्राहक ने माँगा', 'Customer ne manga'),
  'rrLost': (
    'First copy lost / torn',
    'पहली कॉपी खो गई / फट गई',
    'Pehli copy kho gayi / phat gayi'
  ),
  'rrPrinter': ('Printer problem', 'प्रिंटर की दिक्कत', 'Printer problem'),
  'rrRecords': ('For records', 'रिकॉर्ड के लिए', 'Records ke liye'),
  'rrOther': ('Other', 'अन्य', 'Other'),
  // Kitchen multi-order
  'queuePos': ('#{n} in queue', 'कतार में #{n}', 'Queue me #{n}'),
  'sameTableOrders': (
    '{n} orders from this table',
    'इस टेबल के {n} ऑर्डर',
    'Is table ke {n} orders'
  ),
  'pendingCount': ('{n} pending', '{n} बचे', '{n} pending'),
  'servedCount': ('{n} served', '{n} परोसे', '{n} served'),

  'printingWord': ('Printing', 'प्रिंटिंग', 'Printing'),
  'printShowLogo': ('Logo on receipt', 'रसीद पर लोगो', 'Receipt par logo'),
  'printShowGstin': ('GSTIN on receipt', 'रसीद पर GSTIN', 'Receipt par GSTIN'),
  'printShowTable': (
    'Table / order no.',
    'टेबल / ऑर्डर नंबर',
    'Table / order no.'
  ),
  'printWatermark': (
    'DUPLICATE watermark on reprint',
    'Reprint पर DUPLICATE वॉटरमार्क',
    'Reprint par DUPLICATE watermark'
  ),
  'printAutoBill': ('Auto-print bill', 'बिल auto-print', 'Auto-print bill'),
  'printAutoKot': ('Auto-print KOT', 'KOT auto-print', 'Auto-print KOT'),
  'printHeaderHint': (
    'Receipt header (optional)',
    'रसीद हेडर (वैकल्पिक)',
    'Receipt header (optional)'
  ),
  'maxPrints': ('Max bill prints', 'अधिकतम बिल प्रिंट', 'Max bill prints'),
  'copiesWord': ('Copies', 'कॉपी', 'Copies'),
  'maxQtyItem': (
    'Max qty / item',
    'प्रति आइटम अधिकतम मात्रा',
    'Max qty / item'
  ),
  'maxQtyOrder': (
    'Max qty / order',
    'प्रति ऑर्डर अधिकतम मात्रा',
    'Max qty / order'
  ),
  'printingSaved': (
    'Printing settings saved',
    'प्रिंटिंग सेटिंग सेव हुई',
    'Printing settings save ho gayi'
  ),
  'duplicateWord': ('DUPLICATE', 'DUPLICATE', 'DUPLICATE'),
  'bulkTables': ('Add many tables', 'कई टेबल जोड़ें', 'Bulk tables add karo'),
  'bulkPrefixHint': ('Prefix (e.g. T)', 'Prefix (जैसे T)', 'Prefix (jaise T)'),
  'bulkCountHint': (
    'How many? (e.g. 10)',
    'कितनी? (जैसे 10)',
    'Kitni? (jaise 10)'
  ),
  'bulkDone': (
    '{n} tables added',
    '{n} टेबल जुड़ गईं',
    '{n} tables add ho gayi'
  ),
  'bulkPartial': (
    '{n} added, {f} failed (already exist?)',
    '{n} जुड़ीं, {f} नहीं हुईं (पहले से हैं?)',
    '{n} add hui, {f} fail (pehle se hain?)'
  ),

  'joinRequestTitle': (
    'New device wants to join',
    'नया डिवाइस जुड़ना चाहता है',
    'Naya device join karna chahta hai'
  ),
  'joinRequestSub': (
    'Table {label} — {n} device(s) waiting. Allow only if the guest is really at the table.',
    'टेबल {label} — {n} डिवाइस इंतज़ार में। गेस्ट सच में टेबल पर हो तभी Allow करें।',
    'Table {label} — {n} device waiting. Guest sach me table par ho tabhi Allow karo.'
  ),
  'allowWord': ('Allow', 'Allow करें', 'Allow'),
  'rejectWord': ('Reject', 'Reject करें', 'Reject'),
  'rejectDeviceDone': (
    'Device rejected',
    'डिवाइस Reject हो गया',
    'Device reject ho gaya'
  ),
  'capacityHint': (
    'Seats / capacity (optional)',
    'सीट / क्षमता (वैकल्पिक)',
    'Seats / capacity (optional)'
  ),
  'sectionHint': (
    'Section, e.g. AC (optional)',
    'सेक्शन, जैसे AC (वैकल्पिक)',
    'Section, jaise AC (optional)'
  ),
  // API errors
  'errSlow': (
    'Server is slow — it may be waking up, try again in 30 seconds.',
    'सर्वर धीमा है — जाग रहा होगा, 30 सेकंड में फिर कोशिश करें।',
    'Server slow hai — Render free server jag raha hoga, 30 sec me dobara try karo.',
  ),
  'errNetwork': (
    'No network. Check your internet.',
    'नेटवर्क नहीं मिल रहा। इंटरनेट जाँचें।',
    'Network nahi mil raha. Internet check karo.',
  ),
  'errSession': (
    'Session expired, login again.',
    'सेशन खत्म हो गया, फिर लॉगिन करें।',
    'Session expire ho gaya, dobara login karo.',
  ),
};
