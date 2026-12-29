/* TableTurn i18n — English (default) / Hindi (Devanagari) / Hinglish (Roman).
   Karan, 29 Dec 2026: "har jagah hindi eng or hinglish tin language ka
   option rakh by default eng me rhna chahiye".

   How it works: the app renders its mixed English/Hinglish source strings
   as before; this layer translates visible text nodes + placeholder/title/
   aria-label attributes through DICT (exact) + PATTERNS (dynamic values
   like table label / amount) + phrase fallback, and a MutationObserver
   covers dynamic renders (toasts, socket updates, sheets). Original text
   is remembered per node, so switching language re-translates instantly
   without reload. Choice persists per device in localStorage.
   Menu item names/descriptions and restaurant names are data — never
   translated (skip selectors below). Currency stays ₹, times stay IST. */
'use strict';

const TableTurnI18n = (() => {
  const LANGS = ['en', 'hi', 'hinglish'];
  const LANG_LABEL = { en: 'EN', hi: 'हिं', hinglish: 'Hinglish' };
  const STORAGE_KEY = 'tableturn.lang';

  /* [source, english, hindi, hinglish] — source is the string exactly as
     the app renders it today (mixed English/Hinglish). */
  const DICT = [
    ["Verify + Accept", "Verify + Accept", "जाँच करके स्वीकार करो", "Verify + Accept karo"],
    ["Kitchen", "Kitchen", "किचन", "Kitchen"],
    ["Admin", "Admin", "एडमिन", "Admin"],
    ["Waiter", "Waiter", "वेटर", "Waiter"],
    ["Cashier", "Cashier", "कैशियर", "Cashier"],
    ["Scan karke order", "Scan to order", "स्कैन करके ऑर्डर करो", "Scan karke order karo"],
    ["Placed", "Placed", "ऑर्डर मिला", "Order mil gaya"],
    ["Accepted", "Accepted", "स्वीकार किया", "Accept ho gaya"],
    ["Preparing", "Preparing", "बन रहा है", "Ban raha hai"],
    ["Ready", "Ready", "तैयार है", "Ready hai"],
    ["Served", "Served", "परोस दिया", "Serve ho gaya"],
    ["Billed", "Billed", "बिल बन गया", "Bill ban gaya"],
    ["Paid", "Paid", "पेमेंट हो गया", "Payment ho gaya"],
    ["Cancelled", "Cancelled", "कैंसिल हो गया", "Cancel ho gaya"],
    ["trial", "Trial", "ट्रायल", "Trial"],
    ["active", "Active", "चालू", "Active"],
    ["paused", "Paused", "रुका हुआ", "Paused"],
    ["expired", "Expired", "समाप्त", "Expire ho gaya"],
    ["admin", "Admin", "एडमिन", "Admin"],
    ["waiter", "Waiter", "वेटर", "Waiter"],
    ["kitchen", "Kitchen", "किचन", "Kitchen"],
    ["cashier", "Cashier", "कैशियर", "Cashier"],
    ["Owner", "Owner", "मालिक", "Owner"],
    ["Accept", "Accept", "स्वीकार करो", "Accept karo"],
    ["Cancel", "Cancel", "कैंसिल", "Cancel"],
    ["Save", "Save", "सेव करो", "Save karo"],
    ["Close", "Close", "बंद करो", "Close karo"],
    ["Menu", "Menu", "मेनू", "Menu"],
    ["Bag", "Bag", "बैग", "Bag"],
    ["Orders", "Orders", "ऑर्डर", "Orders"],
    ["Order", "Order", "ऑर्डर", "Order"],
    ["Table", "Table", "टेबल", "Table"],
    ["Tables", "Tables", "टेबल", "Tables"],
    ["Total", "Total", "कुल", "Total"],
    ["Subtotal", "Subtotal", "उप-कुल", "Subtotal"],
    ["Amount", "Amount", "रकम", "Amount"],
    ["Reason", "Reason", "कारण", "Reason"],
    ["Photo", "Photo", "फोटो", "Photo"],
    ["Category", "Category", "श्रेणी", "Category"],
    ["Name", "Name", "नाम", "Naam"],
    ["Email", "Email", "ईमेल", "Email"],
    ["Password", "Password", "पासवर्ड", "Password"],
    ["Free", "Free", "मुफ़्त", "Free"],
    ["Live", "Live", "लाइव", "Live"],
    ["New", "New", "नया", "Naya"],
    ["All", "All", "सब", "Sab"],
    ["Veg", "Veg", "शाकाहारी", "Veg"],
    ["Non-veg", "Non-veg", "मांसाहारी", "Non-veg"],
    ["Vegetarian", "Vegetarian", "शाकाहारी", "Vegetarian"],
    ["Non-vegetarian", "Non-vegetarian", "मांसाहारी", "Non-vegetarian"],
    ["Item", "Item", "आइटम", "Item"],
    ["Items", "Items", "आइटम", "Items"],
    ["Qty", "Qty", "मात्रा", "Qty"],
    ["Cash", "Cash", "कैश", "Cash"],
    ["Card", "Card", "कार्ड", "Card"],
    ["Online", "Online", "ऑनलाइन", "Online"],
    ["Bill", "Bill", "बिल", "Bill"],
    ["Restaurant", "Restaurant", "रेस्टोरेंट", "Restaurant"],
    ["Restaurants", "Restaurants", "रेस्टोरेंट", "Restaurants"],
    ["Available", "Available", "उपलब्ध है", "Available hai"],
    ["Unavailable", "Unavailable", "उपलब्ध नहीं", "Available nahi"],
    ["Connecting", "Connecting", "जुड़ रहा है", "Connect ho raha hai"],
    ["Reconnecting", "Reconnecting", "फिर से जुड़ रहा है", "Dobara connect ho raha hai"],
    ["just now", "just now", "अभी-अभी", "abhi-abhi"],
    ["Other", "Other", "अन्य", "Other"],
    ["Revenue", "Revenue", "कमाई", "Revenue"],
    ["GST", "GST", "GST", "GST"],
    ["CGST", "CGST", "CGST", "CGST"],
    ["SGST", "SGST", "SGST", "SGST"],
    ["UTR", "UTR", "UTR", "UTR"],
    ["UPI", "UPI", "UPI", "UPI"],
    ["UPI QR", "UPI QR", "UPI QR", "UPI QR"],
    ["HAVE A NICE DAY!", "HAVE A NICE DAY!", "आपका दिन शुभ हो!", "HAVE A NICE DAY!"],
    ["Payment Successful", "Payment Successful", "पेमेंट हो गया", "Payment Successful"],
    ["Bill ready", "Bill ready", "बिल तैयार है", "Bill ready hai"],
    ["Print receipt", "Print receipt", "रसीद प्रिंट करो", "Receipt print karo"],
    ["Re-print receipt", "Re-print receipt", "रसीद फिर प्रिंट करो", "Receipt dobara print karo"],
    ["Tear receipt", "Tear receipt", "रसीद फाड़ो", "Receipt phaado"],
    ["Thermal print", "Thermal print", "थर्मल प्रिंट", "Thermal print"],
    ["Paper size", "Paper size", "कागज़ का आकार", "Paper size"],
    ["Close receipt", "Close receipt", "रसीद बंद करो", "Receipt band karo"],
    ["Receipt paper size", "Receipt paper size", "रसीद कागज़ का आकार", "Receipt paper size"],
    ["Payment successful — receipt", "Payment successful — receipt", "पेमेंट हो गया — रसीद", "Payment successful — receipt"],
    ["Bill ready — receipt", "Bill ready — receipt", "बिल तैयार — रसीद", "Bill ready — receipt"],
    ["Internet slow/band lag raha hai — connection check karke dobara try karo.", "Internet looks slow/off — check your connection and try again.", "इंटरनेट धीमा/बंद लग रहा है — कनेक्शन देखकर फिर कोशिश करो।", "Internet slow/band lag raha hai — connection check karke dobara try karo."],
    ["Internet band ho gaya — wapas aate hi page khud update hoga.", "Internet went off — the page will update itself when it returns.", "इंटरनेट बंद हो गया — वापस आते ही पेज खुद अपडेट होगा।", "Internet band ho gaya — wapas aate hi page khud update hoga."],
    ["Internet wapas aa gaya ✓", "Internet is back ✓", "इंटरनेट वापस आ गया ✓", "Internet wapas aa gaya ✓"],
    ["Payment window closed", "Payment window closed", "पेमेंट विंडो बंद हो गई", "Payment window band ho gayi"],
    ["Payment failed", "Payment failed", "पेमेंट फेल हो गया", "Payment fail ho gaya"],
    ["Could not load the payment window", "Could not load the payment window", "पेमेंट विंडो नहीं खुली", "Payment window nahi khuli"],
    ["Authentication required", "Please log in first", "पहले लॉगिन करो", "Pehle login karo"],
    ["Invalid email or password", "Invalid email or password", "ईमेल या पासवर्ड गलत है", "Email ya password galat hai"],
    ["Your role cannot perform this action", "Your role cannot do this", "आपके रोल से यह नहीं होगा", "Tumhare role se ye nahi hoga"],
    ["Something went wrong", "Something went wrong", "कुछ गड़बड़ हो गई", "Kuchh gadbad ho gayi"],
    ["Nothing to bill for this session", "Nothing to bill for this session", "इस सेशन का कोई बिल नहीं है", "Is session ka koi bill nahi hai"],
    ["Nothing to update", "Nothing to update", "अपडेट करने को कुछ नहीं", "Update karne ko kuchh nahi"],
    ["Session is already closed", "Session is already closed", "सेशन पहले ही बंद है", "Session pehle hi band hai"],
    ["That email is already in use", "That email is already in use", "यह ईमेल पहले से इस्तेमाल में है", "Ye email pehle se use me hai"],
    ["That admin email is already in use", "That admin email is already in use", "यह एडमिन ईमेल पहले से इस्तेमाल में है", "Ye admin email pehle se use me hai"],
    ["Photo must be an https URL or an uploaded image", "Photo must be an https URL or an uploaded image", "फोटो https लिंक या अपलोड की हुई होनी चाहिए", "Photo https link ya upload ki hui honi chahiye"],
    ["Too many login attempts. Please wait 15 minutes and try again.", "Too many login attempts. Please wait 15 minutes and try again.", "बहुत बार कोशिश हुई। 15 मिनट रुककर फिर कोशिश करो।", "Bahut baar try ho gaya. 15 minute ruk ke dobara try karo."],
    ["Too many orders from this table. Please wait a moment or ask the staff.", "Too many orders from this table. Please wait a moment or ask the staff.", "इस टेबल से बहुत ऑर्डर हो गए। थोड़ा रुको या स्टाफ को बुलाओ।", "Is table se bahut order ho gaye. Thoda ruko ya staff ko bulao."],
    ["This table has a bill pending payment. Please ask the cashier.", "This table has a bill pending payment. Please ask the cashier.", "इस टेबल का बिल बाकी है। कैशियर से बात करो।", "Is table ka bill baki hai. Cashier se baat karo."],
    ["Owner login is not configured. Set OWNER_EMAIL and OWNER_PASSWORD in the server environment.", "Owner login is not configured yet. Ask the owner to set it up on the server.", "ओनर लॉगिन अभी सेट नहीं है। ओनर से सर्वर पर सेट करवाओ।", "Owner login abhi set nahi hai. Owner se server par set karwao."],
    ["Abhi bill banane ke liye koi served order nahi hai.", "No served order to bill yet.", "अभी बिल बनाने के लिए कोई परोसा ऑर्डर नहीं है।", "Abhi bill banane ke liye koi served order nahi hai."],
    ["Abhi kuchh order baki hai — sab serve ho jaye phir bill mangna, ya waiter ko bula lo.", "Some orders are still pending — ask for the bill once everything is served, or call the waiter.", "अभी कुछ ऑर्डर बाकी हैं — सब परोसने के बाद बिल मांगना, या वेटर को बुला लो।", "Abhi kuchh order baki hai — sab serve ho jaye phir bill mangna, ya waiter ko bula lo."],
    ["Bahut baar claim ho gaya — staff ko counter par dikha do, wo confirm kar dega.", "Too many claims — show it to staff at the counter, they will confirm.", "बहुत बार क्लेम हो गया — स्टाफ को काउंटर पर दिखा दो, वो कन्फर्म कर देगा।", "Bahut baar claim ho gaya — staff ko counter par dikha do, wo confirm kar dega."],
    ["Bahut jaldi-jaldi order ho raha hai. Ek minute ruko ya staff ko bulao.", "Orders are coming too fast. Wait a minute or call the staff.", "बहुत जल्दी-जल्दी ऑर्डर हो रहा है। एक मिनट रुको या स्टाफ को बुलाओ।", "Bahut jaldi-jaldi order ho raha hai. Ek minute ruko ya staff ko bulao."],
    ["Bill ki request ja chuki hai — ek minute ruko ya staff ko bulao.", "Bill request already sent — wait a minute or call the staff.", "बिल की रिक्वेस्ट जा चुकी है — एक मिनट रुको या स्टाफ को बुलाओ।", "Bill ki request ja chuki hai — ek minute ruko ya staff ko bulao."],
    ["Cancel ka reason zaroor batao — bina reason order cancel nahi hoga.", "Please give a cancel reason — the order cannot be cancelled without one.", "कैंसिल का कारण ज़रूर बताओ — बिना कारण ऑर्डर कैंसिल नहीं होगा।", "Cancel ka reason zaroor batao — bina reason order cancel nahi hoga."],
    ["Galat PIN hai. Staff se sahi PIN confirm karo.", "Wrong PIN. Confirm the correct PIN with staff.", "गलत PIN है। स्टाफ से सही PIN पूछो।", "Galat PIN hai. Staff se sahi PIN confirm karo."],
    ["Is bill par koi pending payment claim nahi hai.", "No pending payment claim on this bill.", "इस बिल पर कोई पेंडिंग पेमेंट क्लेम नहीं है।", "Is bill par koi pending payment claim nahi hai."],
    ["Kam se kam ek payment method on rakho", "Keep at least one payment method on", "कम से कम एक पेमेंट तरीका चालू रखो", "Kam se kam ek payment method on rakho"],
    ["Subscription renewal due ho gaya hai — owner se baat karke renew kar lo. Kaam abhi bhi chal raha hai, kuchh band nahi hua.", "Subscription renewal is due — talk to the owner to renew. Everything still works, nothing is stopped.", "सब्सक्रिप्शन रिन्यूअल देय है — ओनर से बात करके रिन्यू कर लो। काम अभी भी चल रहा है, कुछ बंद नहीं हुआ।", "Subscription renewal due ho gaya hai — owner se baat karke renew kar lo. Kaam abhi bhi chal raha hai, kuchh band nahi hua."],
    ["Table PIN daalo — staff ne jo 4-digit PIN diya hai wahi.", "Enter the Table PIN — the 4-digit PIN staff gave you.", "टेबल PIN डालो — स्टाफ ने जो 4-अंकों का PIN दिया है वही।", "Table PIN daalo — staff ne jo 4-digit PIN diya hai wahi."],
    ["Table abhi staff ne open nahi ki hai. Staff ko bolo table open karke PIN de dein.", "Staff has not opened this table yet. Ask them to open it and give you the PIN.", "स्टाफ ने अभी टेबल नहीं खोली है। स्टाफ को बोलो टेबल खोलकर PIN दे दें।", "Table abhi staff ne open nahi ki hai. Staff ko bolo table open karke PIN de dein."],
    ["Table occupied hai — dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo, wo \"Allow new device\" kar denge.", "Table is occupied — ordering is going on from another phone. If this is your table, confirm with staff; they will allow your device.", "टेबल पर दूसरा फोन चल रहा है। अगर यह आपकी ही टेबल है तो स्टाफ से पूछो, वो आपका फोन Allow कर देंगे।", "Table occupied hai — dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo, wo \"Allow new device\" kar denge."],
    ["UPI ID format sahi nahi hai", "UPI ID format is not right", "UPI ID का फॉर्मेट सही नहीं है", "UPI ID format sahi nahi hai"],
    ["UPI ID sahi nahi lag rahi — format kuchh aisa hota hai: naam@okhdfcbank", "UPI ID does not look right — format is like naam@okhdfcbank", "UPI ID सही नहीं लग रही — फॉर्मेट कुछ ऐसा होता है: naam@okhdfcbank", "UPI ID sahi nahi lag rahi — format kuchh aisa hota hai: naam@okhdfcbank"],
    ["UPI on karne ke liye UPI ID chahiye", "UPI ID is needed to turn UPI on", "UPI चालू करने के लिए UPI ID चाहिए", "UPI on karne ke liye UPI ID chahiye"],
    ["UPI on karne ke liye pehle apni UPI ID daalo", "Enter your UPI ID first to turn UPI on", "UPI चालू करने के लिए पहले अपनी UPI ID डालो", "UPI on karne ke liye pehle apni UPI ID daalo"],
    ["UPI payment is restaurant me on nahi hai — counter par pay karo.", "UPI payment is not on at this restaurant — pay at the counter.", "इस रेस्टोरेंट में UPI पेमेंट चालू नहीं है — काउंटर पर पे करो।", "UPI payment is restaurant me on nahi hai — counter par pay karo."],
    ["UTR 12 digit ka hona chahiye — guest ke UPI app wala reference number daalo.", "UTR must be 12 digits — enter the reference number from the guest's UPI app.", "UTR 12 अंकों का होना चाहिए — गेस्ट के UPI ऐप वाला रेफरेंस नंबर डालो।", "UTR 12 digit ka hona chahiye — guest ke UPI app wala reference number daalo."],
    ["UTR 12 digit ka hota hai — apne UPI app me payment kholo, wahan \"UTR / Reference number\" milega. Nahi mil raha to khali chhod do.", "UTR is 12 digits — open the payment in your UPI app to find the UTR / Reference number. Leave it blank if you cannot find it.", "UTR 12 अंकों का होता है — अपने UPI ऐप में पेमेंट खोलो, वहां UTR / रेफरेंस नंबर मिलेगा। नहीं मिल रहा तो खाली छोड़ दो।", "UTR 12 digit ka hota hai — apne UPI app me payment kholo, wahan \"UTR / Reference number\" milega. Nahi mil raha to khali chhod do."],
    ["Waiter ko bula liya hai — thoda ruko, wo aa raha hai.", "Waiter called — please wait, they are coming.", "वेटर को बुला लिया है — थोड़ा रुको, वो आ रहा है।", "Waiter ko bula liya hai — thoda ruko, wo aa raha hai."],
    ["Ye bill is phone ka nahi hai. Staff se confirm karo.", "This bill does not belong to this phone. Please confirm with staff.", "यह बिल इस फोन का नहीं है। स्टाफ से पूछो।", "Ye bill is phone ka nahi hai. Staff se confirm karo."],
    ["Ye restaurant abhi TableTurn par active nahi hai. Staff se baat karo.", "This restaurant is not active on TableTurn yet. Please talk to staff.", "यह रेस्टोरेंट अभी TableTurn पर चालू नहीं है। स्टाफ से बात करो।", "Ye restaurant abhi TableTurn par active nahi hai. Staff se baat karo."],
    ["Ye restaurant abhi active nahi hai.", "This restaurant is not active yet.", "यह रेस्टोरेंट अभी चालू नहीं है।", "Ye restaurant abhi active nahi hai."],
    ["Ye restaurant abhi active nahi hai. Owner se baat karo.", "This restaurant is not active yet. Talk to the owner.", "यह रेस्टोरेंट अभी चालू नहीं है। ओनर से बात करो।", "Ye restaurant abhi active nahi hai. Owner se baat karo."],
    ["Ye table is phone se judi nahi hai. Staff se confirm karo.", "This table is not linked to this phone. Please confirm with staff.", "यह टेबल इस फोन से जुड़ी नहीं है। स्टाफ से पूछो।", "Ye table is phone se judi nahi hai. Staff se confirm karo."],
    ["duplicate UTR — pehle hi confirm ho chuka hai", "Duplicate UTR — already confirmed earlier", "डुप्लीकेट UTR — पहले ही कन्फर्म हो चुका है", "duplicate UTR — pehle hi confirm ho chuka hai"],
    ["TableTurn — Order at your table", "TableTurn — Order at your table", "TableTurn — अपनी टेबल से ऑर्डर करो", "TableTurn — Apni table se order karo"],
    ["TableTurn — Staff", "TableTurn — Staff", "TableTurn — स्टाफ", "TableTurn — Staff"],
    ["TableTurn — Owner dashboard", "TableTurn — Owner dashboard", "TableTurn — ओनर डैशबोर्ड", "TableTurn — Owner dashboard"],
    ["TableTurn — QR ordering & kitchen display for small restaurants", "TableTurn — QR ordering & kitchen display for small restaurants", "TableTurn — छोटे रेस्टोरेंट के लिए QR ऑर्डरिंग और किचन डिस्प्ले", "TableTurn — Chhote restaurant ke liye QR ordering aur kitchen display"],
    ["(optional)", "(optional)", "(वैकल्पिक)", "(optional)"],
    ["+ Add", "+ Add", "+ जोड़ें", "+ Add karo"],
    ["Abhi koi order nahi", "No orders yet", "अभी कोई ऑर्डर नहीं है", "Abhi koi order nahi"],
    ["Abhi order nahi ho sakta — staff se confirm karo.", "You can't order right now — please confirm with the staff.", "अभी ऑर्डर नहीं हो सकता — स्टाफ़ से पुष्टि करें।", "Abhi order nahi ho sakta — staff se confirm karo."],
    ["Add one", "Add one", "एक और जोड़ें", "Ek aur add karo"],
    ["Add to", "Add to", "इसमें जोड़ें", "Isme add karo"],
    ["Add to bag ·", "Add to bag ·", "बैग में जोड़ें ·", "Bag me add karo ·"],
    ["Added to your bag", "Added to your bag", "आपके बैग में जोड़ दिया गया", "Aapke bag me add ho gaya"],
    ["Amount match nahi hua — sahi total", "The amount didn't match — please check the correct total", "रकम मेल नहीं खाई — सही कुल रकम देखें", "Amount match nahi hua — sahi total"],
    ["Back to menu", "Back to menu", "मेन्यू पर वापस जाएँ", "Menu par wapas jao"],
    ["Bag khaali hai", "Your bag is empty", "बैग खाली है", "Bag khaali hai"],
    ["Bhej rahe hain…", "Sending…", "भेज रहे हैं…", "Bhej rahe hain…"],
    ["Bill bana rahe hain…", "Preparing your bill…", "बिल बना रहे हैं…", "Bill bana rahe hain…"],
    ["Bill bante hi UPI QR / Cash / Card options yahin aa jayenge.", "As soon as the bill is ready, UPI QR / Cash / Card options will appear here.", "बिल बनते ही UPI QR / Cash / Card विकल्प यहीं आ जाएँगे।", "Bill bante hi UPI QR / Cash / Card options yahin aa jayenge."],
    ["Bill dekho", "View bill", "बिल देखें", "Bill dekho"],
    ["Bill is ready.", "Bill is ready.", "बिल तैयार है।", "Bill ready hai."],
    ["Bill maango / Pay karo 💸", "Ask for the bill / Pay 💸", "बिल माँगें / भुगतान करें 💸", "Bill maango / Pay karo 💸"],
    ["Bill paid ✓", "Bill paid ✓", "बिल का भुगतान हो गया ✓", "Bill paid ✓"],
    ["Bill par add hoga", "Will be added to your bill", "बिल में जुड़ जाएगा", "Bill par add hoga"],
    ["Bill ready hai — payment method chuno", "Your bill is ready — choose a payment method", "बिल तैयार है — भुगतान का तरीका चुनें", "Bill ready hai — payment method chuno"],
    ["Bill ready hai — pehle bill clear karo, phir naya order hoga.", "Your bill is ready — please clear it first, then you can place a new order.", "बिल तैयार है — पहले बिल का भुगतान करें, फिर नया ऑर्डर होगा।", "Bill ready hai — pehle bill clear karo, phir naya order hoga."],
    ["Call waiter / see your orders", "Call waiter / see your orders", "वेटर को बुलाएँ / अपने ऑर्डर देखें", "Waiter ko bulao / apne orders dekho"],
    ["Card counter par chalega.", "Card payment is available at the counter.", "कार्ड काउंटर पर चलेगा।", "Card counter par chalega."],
    ["Cash counter par do.", "Please pay cash at the counter.", "नकद काउंटर पर दें।", "Cash counter par do."],
    ["Confirming payment…", "Confirming payment…", "भुगतान की पुष्टि हो रही है…", "Payment confirm ho raha hai…"],
    ["Counter par", "At the counter", "काउंटर पर", "Counter par"],
    ["Dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo — wo \"Allow new device\" kar denge, phir refresh karo.", "Ordering is in progress from another phone. If this is your table, please confirm with the staff — they will enable \"Allow new device\", then refresh.", "दूसरे फ़ोन से ऑर्डर चल रहा है। अगर यह आपकी ही टेबल है तो स्टाफ़ से पुष्टि करें — वे \"Allow new device\" कर देंगे, फिर रिफ़्रेश करें।", "Dusre phone se order chal raha hai. Agar ye aapki hi table hai to staff se confirm karo — wo \"Allow new device\" kar denge, phir refresh karo."],
    ["Filters", "Filters", "फ़िल्टर", "Filters"],
    ["Good food,", "Good food,", "अच्छा खाना,", "Achha khana,"],
    ["Guest", "Guest", "अतिथि", "Guest"],
    ["Kabhi-kabhi UPI app me dikhne me 1-2 minute lagta hai.", "Sometimes it takes 1-2 minutes to appear in the UPI app.", "कभी-कभी UPI ऐप में दिखने में 1-2 मिनट लगते हैं।", "Kabhi-kabhi UPI app me dikhne me 1-2 minute lagta hai."],
    ["Kam mirchi, bina pyaaz…", "Less spicy, no onion…", "कम मिर्ची, बिना प्याज़…", "Kam mirchi, bina pyaaz…"],
    ["Khana ho gaya? 😋", "Finished your meal? 😋", "खाना हो गया? 😋", "Khana ho gaya? 😋"],
    ["Kisi bhi UPI app se scan karo — amount pehle se bhara hai.", "Scan with any UPI app — the amount is already filled in.", "किसी भी UPI ऐप से स्कैन करें — रकम पहले से भरी है।", "Kisi bhi UPI app se scan karo — amount pehle se bhara hai."],
    ["Kitchen ke liye note", "Note for the kitchen", "किचन के लिए नोट", "Kitchen ke liye note"],
    ["Kuchh nahi mila", "Nothing found", "कुछ नहीं मिला", "Kuchh nahi mila"],
    ["Loading menu", "Loading menu", "मेन्यू लोड हो रहा है", "Menu load ho raha hai"],
    ["Menu categories", "Menu categories", "मेन्यू श्रेणियाँ", "Menu categories"],
    ["Menu dekho", "View menu", "मेन्यू देखें", "Menu dekho"],
    ["Menu filters", "Menu filters", "मेन्यू फ़िल्टर", "Menu filters"],
    ["Menu load nahi hua", "The menu could not be loaded", "मेन्यू लोड नहीं हुआ", "Menu load nahi hua"],
    ["Menu se kuchh delicious add karo, phir yahin se order hoga.", "Add something delicious from the menu, then order from here.", "मेन्यू से कुछ स्वादिष्ट जोड़ें, फिर यहीं से ऑर्डर होगा।", "Menu se kuchh delicious add karo, phir yahin se order hoga."],
    ["Menu se kuchh delicious chuno — order yahin live dikhega.", "Choose something delicious from the menu — your order will appear here live.", "मेन्यू से कुछ स्वादिष्ट चुनें — ऑर्डर यहीं लाइव दिखेगा।", "Menu se kuchh delicious chuno — order yahin live dikhega."],
    ["Mild spice", "Mild spice", "हल्की मिर्ची", "Halki mirchi"],
    ["New orders are paused until this bill is paid.", "New orders are paused until this bill is paid.", "बिल का भुगतान होने तक नए ऑर्डर रुके हैं।", "Bill pay hone tak naye orders ruke hain."],
    ["Note for the kitchen (optional)", "Note for the kitchen (optional)", "किचन के लिए नोट (वैकल्पिक)", "Kitchen ke liye note (optional)"],
    ["Online payment is not enabled here. Please pay at the counter.", "Online payment is not enabled here. Please pay at the counter.", "यहाँ ऑनलाइन भुगतान चालू नहीं है। कृपया काउंटर पर भुगतान करें।", "Yahan online payment chalu nahi hai. Counter par pay karo."],
    ["Open your bag", "Open your bag", "अपना बैग खोलें", "Apna bag kholo"],
    ["Order placed. The kitchen has it.", "Order placed. The kitchen has it.", "ऑर्डर हो गया। किचन को मिल गया है।", "Order ho gaya. Kitchen ko mil gaya hai."],
    ["Pay ho jaye to neeche wala button dabao, staff confirm kar dega.", "Once you've paid, tap the button below and the staff will confirm.", "भुगतान हो जाए तो नीचे वाला बटन दबाएँ, स्टाफ़ पुष्टि कर देगा।", "Pay ho jaye to neeche wala button dabao, staff confirm kar dega."],
    ["Payment ho gaya ✓", "Payment done ✓", "भुगतान हो गया ✓", "Payment ho gaya ✓"],
    ["Payment ho gaya? UTR / reference number daalo (12 digit)", "Paid already? Enter the UTR / reference number (12 digits)", "भुगतान हो गया? UTR / रेफ़रेंस नंबर डालें (12 अंक)", "Payment ho gaya? UTR / reference number daalo (12 digit)"],
    ["Payment method chuno", "Choose a payment method", "भुगतान का तरीका चुनें", "Payment method chuno"],
    ["Payment received — thank you.", "Payment received — thank you.", "भुगतान मिल गया — धन्यवाद।", "Payment mil gaya — thank you."],
    ["Payment submitted. Confirming with the restaurant…", "Payment submitted. Confirming with the restaurant…", "भुगतान भेज दिया गया। रेस्टोरेंट से पुष्टि हो रही है…", "Payment bhej diya. Restaurant se confirm ho raha hai…"],
    ["Pehla order hai, isliye kitchen se pehle table par confirm hoga — bas ek minute.", "This is the first order, so it will be confirmed at your table before going to the kitchen — just a minute.", "पहला ऑर्डर है, इसलिए किचन से पहले टेबल पर पुष्टि होगी — बस एक मिनट।", "Pehla order hai, isliye kitchen se pehle table par confirm hoga — bas ek minute."],
    ["Placing order…", "Placing order…", "ऑर्डर भेजा जा रहा है…", "Order bhej rahe hain…"],
    ["Please scan the QR code on your table again.", "Please scan the QR code on your table again.", "कृपया अपनी टेबल का QR कोड फिर से स्कैन करें।", "Apni table ka QR code phir se scan karo."],
    ["Receipt abhi load nahi hui — ek second me phir try karo", "The receipt hasn't loaded yet — please try again in a second", "रसीद अभी लोड नहीं हुई — एक सेकंड में फिर कोशिश करें", "Receipt abhi load nahi hui — ek second me phir try karo"],
    ["Receipt dekho / View receipt", "View receipt", "रसीद देखें / View receipt", "Receipt dekho / View receipt"],
    ["Remove from", "Remove from", "इससे हटाएँ", "Isse hatao"],
    ["Remove one", "Remove one", "एक हटाएँ", "Ek hatao"],
    ["Saath mein ye bhi?", "How about these too?", "साथ में ये भी?", "Saath mein ye bhi?"],
    ["Scan karke order karo — kitchen tak seedha, bina waiter ko bulaye.", "Scan to order — straight to the kitchen, without calling a waiter.", "स्कैन करके ऑर्डर करें — सीधे किचन तक, बिना वेटर को बुलाए।", "Scan karke order karo — kitchen tak seedha, bina waiter ko bulaye."],
    ["Scan karke pay karo", "Scan to pay", "स्कैन करके भुगतान करें", "Scan karke pay karo"],
    ["Search results", "Search results", "खोज परिणाम", "Search results"],
    ["Search the menu", "Search the menu", "मेन्यू में खोजें", "Menu me search karo"],
    ["Search the menu…", "Search the menu…", "मेन्यू में खोजें…", "Menu me search karo…"],
    ["Sirf vegetarian items", "Vegetarian items only", "सिर्फ़ शाकाहारी आइटम", "Sirf vegetarian items"],
    ["Something went wrong loading the menu. Please try again.", "Something went wrong loading the menu. Please try again.", "मेन्यू लोड करने में कुछ गड़बड़ हुई। कृपया फिर कोशिश करें।", "Menu load karne me kuchh gadbad hui. Phir try karo."],
    ["Spicy 🌶", "Spicy 🌶", "तीखा 🌶", "Teekha 🌶"],
    ["Staff apne UPI app me payment dekh ke confirm karega — receipt yahin aa jayegi. Screen band mat karo, bas ek minute.", "The staff will check the payment in their UPI app and confirm — your receipt will appear here. Please don't close this screen, just a minute.", "स्टाफ़ अपने UPI ऐप में भुगतान देखकर पुष्टि करेगा — रसीद यहीं आ जाएगी। स्क्रीन बंद न करें, बस एक मिनट।", "Staff apne UPI app me payment dekh ke confirm karega — receipt yahin aa jayegi. Screen band mat karo, bas ek minute."],
    ["Staff confirm kar raha hai…", "The staff is confirming…", "स्टाफ़ पुष्टि कर रहा है…", "Staff confirm kar raha hai…"],
    ["Staff ko amount match nahi hua — bill screen par sahi total dekho", "The staff found the amount didn't match — please check the correct total on the bill screen", "स्टाफ़ को रकम मेल नहीं खाई — बिल स्क्रीन पर सही कुल रकम देखें", "Staff ko amount match nahi hua — bill screen par sahi total dekho"],
    ["Staff ko bata diya — wo confirm kar raha hai", "We've informed the staff — they are confirming", "स्टाफ़ को बता दिया — वह पुष्टि कर रहा है", "Staff ko bata diya — wo confirm kar raha hai"],
    ["Staff ko bolo table open karke PIN de dein, phir yahin order ho jayega.", "Ask the staff to open the table and give you the PIN, then you can order here.", "स्टाफ़ से कहें कि टेबल खोलकर PIN दे दें, फिर यहीं ऑर्डर हो जाएगा।", "Staff ko bolo table open karke PIN de dein, phir yahin order ho jayega."],
    ["Staff ko payment abhi dikha nahi — UTR daal ke dobara batao ya counter par dikhao", "The staff can't see the payment yet — enter the UTR and notify again, or show it at the counter", "स्टाफ़ को भुगतान अभी नहीं दिखा — UTR डालकर दोबारा बताएँ या काउंटर पर दिखाएँ", "Staff ko payment abhi dikha nahi — UTR daal ke dobara batao ya counter par dikhao"],
    ["Staff ko payment abhi dikha nahi.", "The staff can't see the payment yet.", "स्टाफ़ को भुगतान अभी नहीं दिखा।", "Staff ko payment abhi dikha nahi."],
    ["Staff ne approve kar diya — ab order kar sakte ho", "The staff has approved — you can order now", "स्टाफ़ ने मंज़ूरी दे दी — अब ऑर्डर कर सकते हैं", "Staff ne approve kar diya — ab order kar sakte ho"],
    ["Staff ne jo 4-digit PIN diya hai, order karte time wahi daalna hai. Ek baar hi lagega.", "Enter the 4-digit PIN given by the staff when ordering. You'll need it only once.", "स्टाफ़ ने जो 4-अंकों का PIN दिया है, ऑर्डर करते समय वही डालना है। एक बार ही लगेगा।", "Staff ne jo 4-digit PIN diya hai, order karte time wahi daalna hai. Ek baar hi lagega."],
    ["Staff verify kar rahe hain.", "The staff is verifying.", "स्टाफ़ जाँच कर रहे हैं।", "Staff verify kar rahe hain."],
    ["Staff wala 4-digit Table PIN daalo.", "Enter the 4-digit Table PIN given by the staff.", "स्टाफ़ वाला 4-अंकों का Table PIN डालें।", "Staff wala 4-digit Table PIN daalo."],
    ["Table PIN (staff se mila 4-digit)", "Table PIN (4-digit, from staff)", "Table PIN (स्टाफ़ से मिला 4-अंकों का)", "Table PIN (staff se mila 4-digit)"],
    ["Table PIN lagega.", "A Table PIN is required.", "Table PIN लगेगा।", "Table PIN lagega."],
    ["Table abhi open nahi hai — staff se table open karwao.", "This table isn't open yet — ask the staff to open it.", "टेबल अभी खुली नहीं है — स्टाफ़ से टेबल खुलवाएँ।", "Table abhi open nahi hai — staff se table open karwao."],
    ["Table abhi open nahi hai.", "This table isn't open yet.", "टेबल अभी खुली नहीं है।", "Table abhi open nahi hai."],
    ["Table code missing hai", "Table code is missing", "टेबल कोड गायब है", "Table code missing hai"],
    ["Table dusre phone se chal rahi hai — staff se \"Allow new device\" karwao.", "This table is in use on another phone — ask the staff to enable \"Allow new device\".", "टेबल दूसरे फ़ोन से चल रही है — स्टाफ़ से \"Allow new device\" करवाएँ।", "Table dusre phone se chal rahi hai — staff se \"Allow new device\" karwao."],
    ["Table occupied hai.", "This table is occupied.", "टेबल भरी हुई है।", "Table occupied hai."],
    ["UPI app kholo aur pay karo", "Open your UPI app and pay", "UPI ऐप खोलें और भुगतान करें", "UPI app kholo aur pay karo"],
    ["UPI app me payment kholo — wahan UTR / Reference number milega. Isse staff ko payment turant mil jata hai.", "Open the payment in your UPI app — you'll find the UTR / Reference number there. This helps the staff find your payment instantly.", "UPI ऐप में भुगतान खोलें — वहाँ UTR / Reference नंबर मिलेगा। इससे स्टाफ़ को भुगतान तुरंत मिल जाता है।", "UPI app me payment kholo — wahan UTR / Reference number milega. Isse staff ko payment turant mil jata hai."],
    ["UTR 12 digit ka hota hai — UPI app me payment khol ke dekho, ya \"UTR nahi pata\" dabao", "A UTR is 12 digits — open the payment in your UPI app to check, or tap \"UTR nahi pata\"", "UTR 12 अंकों का होता है — UPI ऐप में भुगतान खोलकर देखें, या \"UTR nahi pata\" दबाएँ", "UTR 12 digit ka hota hai — UPI app me payment khol ke dekho, ya \"UTR nahi pata\" dabao"],
    ["UTR nahi pata — staff ko bata do", "I don't know the UTR — inform the staff", "UTR नहीं पता — स्टाफ़ को बता दें", "UTR nahi pata — staff ko bata do"],
    ["UTR:", "UTR:", "UTR:", "UTR:"],
    ["Veg filter on hai —", "Veg filter is on —", "वेज फ़िल्टर चालू है —", "Veg filter on hai —"],
    ["Veg only", "Veg only", "सिर्फ़ वेज", "Sirf veg"],
    ["Waiter ko bula liya — wo table par aa raha hai", "We've called the waiter — they're coming to your table", "वेटर को बुला लिया — वह टेबल पर आ रहा है", "Waiter ko bula liya — wo table par aa raha hai"],
    ["We could not find this table. Please scan the QR code on your table again.", "We could not find this table. Please scan the QR code on your table again.", "हमें यह टेबल नहीं मिली। कृपया अपनी टेबल का QR कोड फिर से स्कैन करें।", "Ye table nahi mili. Apni table ka QR code phir se scan karo."],
    ["Ye order cancel ho gaya.", "This order was cancelled.", "यह ऑर्डर रद्द हो गया।", "Ye order cancel ho gaya."],
    ["Your bag", "Your bag", "आपका बैग", "Aapka bag"],
    ["Your bill", "Your bill", "आपका बिल", "Aapka bill"],
    ["Your bill is ready.", "Your bill is ready.", "आपका बिल तैयार है।", "Aapka bill ready hai."],
    ["Your order is ready.", "Your order is ready.", "आपका ऑर्डर तैयार है।", "Aapka order ready hai."],
    ["Your orders", "Your orders", "आपके ऑर्डर", "Aapke orders"],
    ["made fresh", "made fresh", "ताज़ा बना हुआ", "taaza bana hua"],
    ["✓ Added", "✓ Added", "✓ जोड़ दिया", "✓ Add ho gaya"],
    ["(PIN mode off hai)", "(PIN mode is off)", "(PIN मोड बंद है)", "(PIN mode off hai)"],
    ["(app ke hisaab se naam badal sakte hain).", "(You can change the name as per the app).", "(ऐप के हिसाब से नाम बदल सकते हैं)।", "(app ke hisaab se naam badal sakte hain)."],
    ["(guest ko batao)", "(tell the guest)", "(मेहमान को बताओ)", "(guest ko batao)"],
    ["+ PIN banao", "+ Create PIN", "+ PIN बनाओ", "+ PIN banao"],
    ["+ UTR", "+ UTR", "+ UTR", "+ UTR"],
    ["Abhi free/trial chal raha hai — amount set nahi hai.", "Right now it's free/on trial — no amount is set.", "अभी मुफ़्त/ट्रायल चल रहा है — कोई राशि तय नहीं है।", "Abhi free/trial chal raha hai — amount set nahi hai."],
    ["Add item", "Add item", "आइटम जोड़ो", "Item add karo"],
    ["Add menu item", "Add menu item", "मेन्यू आइटम जोड़ो", "Menu item add karo"],
    ["Add table", "Add table", "टेबल जोड़ो", "Table add karo"],
    ["Agla renewal / due date:", "Next renewal / due date:", "अगला नवीनीकरण / देय तिथि:", "Agla renewal / due date:"],
    ["All table QR codes", "All table QR codes", "सभी टेबल QR कोड", "Saare table QR codes"],
    ["Allow new device", "Allow new device", "नए डिवाइस की अनुमति दो", "Naya device allow karo"],
    ["Amount (Rs)", "Amount (Rs)", "राशि (Rs)", "Amount (Rs)"],
    ["Apni UPI ID", "Your UPI ID", "अपनी UPI ID", "Apni UPI ID"],
    ["Approved phones", "Approved phones", "स्वीकृत फ़ोन", "Approved phones"],
    ["Auto verification (bank SMS) · FREE", "Auto verification (bank SMS) · FREE", "स्वचालित सत्यापन (बैंक SMS) · मुफ़्त", "Auto verification (bank SMS) · FREE"],
    ["Auto-match nahi hua", "No auto-match found", "ऑटो-मैच नहीं हुआ", "Auto-match nahi hua"],
    ["Average bill", "Average bill", "औसत बिल", "Average bill"],
    ["Bataya", "Reported", "बताया", "Bataya"],
    ["Bill pending", "Bill pending", "बिल बाकी है", "Bill pending hai"],
    ["Bill ready hone par customer ko yahi methods dikhenge. UPI ID daal ke UPI on karo to customer ke phone par exact amount wala QR aayega — paisa seedha tumhare UPI par. Ye sirf restaurant admin badal sakta hai.", "When the bill is ready, the customer will see these methods. Add a UPI ID and turn UPI on, and the customer will get a QR for the exact amount on their phone — the money goes straight to your UPI. Only the restaurant admin can change this.", "बिल तैयार होने पर ग्राहक को यही तरीके दिखेंगे। UPI ID डालकर UPI चालू करो तो ग्राहक के फ़ोन पर सही राशि वाला QR आएगा — पैसा सीधा तुम्हारे UPI पर जाएगा। यह सिर्फ़ रेस्टोरेंट एडमिन बदल सकता है।", "Bill ready hone par customer ko yahi methods dikhenge. UPI ID daal ke UPI on karo to customer ke phone par exact amount wala QR aayega — paisa seedha tumhare UPI par. Ye sirf restaurant admin badal sakta hai."],
    ["Bill total", "Bill total", "बिल का कुल", "Bill total"],
    ["Billing waiter/cashier karta hai.", "The waiter/cashier does the billing.", "बिलिंग वेटर/कैशियर करता है।", "Billing waiter/cashier karta hai."],
    ["Bills paid", "Bills paid", "भुगतान हुए बिल", "Paid bills"],
    ["Body JSON rakho:", "Keep the body as JSON:", "बॉडी JSON रखो:", "Body JSON rakho:"],
    ["Business day runs midnight to midnight IST (Asia/Kolkata).", "Business day runs midnight to midnight IST (Asia/Kolkata).", "कारोबारी दिन आधी रात से आधी रात IST (Asia/Kolkata) तक चलता है।", "Business day aadhi raat se aadhi raat IST (Asia/Kolkata) tak chalta hai."],
    ["Cancel kar rahe hain…", "Cancelling…", "रद्द कर रहे हैं…", "Cancel kar rahe hain…"],
    ["Cancel kiya", "Cancelled by", "रद्द किया", "Cancel kiya"],
    ["Cancelled items", "Cancelled items", "रद्द किए गए आइटम", "Cancelled items"],
    ["Card (Rs)", "Card (Rs)", "कार्ड (Rs)", "Card (Rs)"],
    ["Card mila — confirm", "Card payment received — confirm", "कार्ड मिला — पुष्टि करो", "Card mila — confirm"],
    ["Cash (Rs)", "Cash (Rs)", "नकद (Rs)", "Cash (Rs)"],
    ["Cash mila — confirm", "Cash received — confirm", "नकद मिला — पुष्टि करो", "Cash mila — confirm"],
    ["Change QR", "Change QR", "QR बदलो", "QR change karo"],
    ["Checklist: apne UPI app / bank me", "Checklist: in your UPI app / bank", "चेकलिस्ट: अपने UPI ऐप / बैंक में", "Checklist: apne UPI app / bank me"],
    ["Claim reject kar diya — guest ko bata diya hai", "Claim rejected — the guest has been informed", "दावा अस्वीकार कर दिया — मेहमान को बता दिया है", "Claim reject kar diya — guest ko bata diya hai"],
    ["Close / kick session", "Close / kick session", "सत्र बंद करो / बाहर निकालो", "Session close / kick karo"],
    ["Collect online", "Collect online", "ऑनलाइन वसूलो", "Online collect karo"],
    ["Copy failed — long-press the link instead", "Copy failed — long-press the link instead", "कॉपी नहीं हुआ — इसके बजाय लिंक को देर तक दबाओ", "Copy fail ho gaya — link ko long-press karo"],
    ["Copy link", "Copy link", "लिंक कॉपी करो", "Link copy karo"],
    ["Credit amount", "Credit amount", "जमा राशि", "Credit amount"],
    ["Customer ne mana kiya", "The customer declined", "ग्राहक ने मना किया", "Customer ne mana kiya"],
    ["Day summary", "Day summary", "दिन का सारांश", "Din ka summary"],
    ["Demo logins (password", "Demo logins (password", "डेमो लॉगिन (पासवर्ड", "Demo logins (password"],
    ["Description (optional)", "Description (optional)", "विवरण (वैकल्पिक)", "Description (optional)"],
    ["Din bhar ka hisaab — revenue, GST, item-wise sales.", "The full day's account — revenue, GST, item-wise sales.", "दिन भर का हिसाब — आय, GST, आइटम-वार बिक्री।", "Din bhar ka hisaab — revenue, GST, item-wise sales."],
    ["Enter a valid price", "Enter a valid price", "सही कीमत डालो", "Sahi price daalo"],
    ["Fake order lage to Close dabao — session band, table free, unpaid bill hat jayega.", "If an order looks fake, tap Close — the session will end, the table will be freed, and the unpaid bill will be removed.", "फ़र्ज़ी ऑर्डर लगे तो Close दबाओ — सत्र बंद होगा, टेबल खाली होगी और बिना भुगतान वाला बिल हट जाएगा।", "Fake order lage to Close dabao — session band, table free, unpaid bill hat jayega."],
    ["Filter banao: sirf bank/UPI wale sender (jaise HDFCBK, SBIINB, PAYTM) ke SMS forward hon.", "Create a filter: only SMS from bank/UPI senders (such as HDFCBK, SBIINB, PAYTM) should be forwarded.", "फ़िल्टर बनाओ: सिर्फ़ बैंक/UPI वाले भेजने वालों (जैसे HDFCBK, SBIINB, PAYTM) के SMS आगे भेजे जाएँ।", "Filter banao: sirf bank/UPI wale sender (jaise HDFCBK, SBIINB, PAYTM) ke SMS forward hon."],
    ["Floor & billing", "Floor & billing", "फ़्लोर और बिलिंग", "Floor aur billing"],
    ["GST (Rs)", "GST (Rs)", "GST (Rs)", "GST (Rs)"],
    ["GST rate (%)", "GST rate (%)", "GST दर (%)", "GST rate (%)"],
    ["Galat order ban gaya", "Wrong order was placed", "ग़लत ऑर्डर बन गया", "Galat order ban gaya"],
    ["Generate bill", "Generate bill", "बिल बनाओ", "Bill banao"],
    ["Guest QR scan karke seedha order kar sakta hai. Pehla phone session lock kar dega; dusra phone bina approval order nahi kar payega.", "Guests can scan the QR and order directly. The first phone will lock the session; a second phone cannot order without approval.", "मेहमान QR स्कैन करके सीधा ऑर्डर कर सकता है। पहला फ़ोन सत्र लॉक कर देगा; दूसरा फ़ोन बिना स्वीकृति ऑर्डर नहीं कर पाएगा।", "Guest QR scan karke seedha order kar sakta hai. Pehla phone session lock kar dega; dusra phone bina approval order nahi kar payega."],
    ["Guest ke UPI app wala reference", "Reference from the guest's UPI app", "मेहमान के UPI ऐप वाला संदर्भ", "Guest ke UPI app wala reference"],
    ["Guest link copied", "Guest link copied", "मेहमान का लिंक कॉपी हो गया", "Guest link copy ho gaya"],
    ["Guest ne bataya", "Reported by the guest", "मेहमान ने बताया", "Guest ne bataya"],
    ["Har table ka QR permanent hai — ek baar print karke chipka do, roz nahi badalna padega.", "Each table's QR is permanent — print and stick it once, no need to change it every day.", "हर टेबल का QR स्थायी है — एक बार छापकर चिपका दो, रोज़ नहीं बदलना पड़ेगा।", "Har table ka QR permanent hai — ek baar print karke chipka do, roz nahi badalna padega."],
    ["Hourly revenue chart", "Hourly revenue chart", "प्रति घंटा आय चार्ट", "Har ghante ki revenue chart"],
    ["Is amount ka koi unpaid bill nahi hai — shayad koi aur UPI payment tha.", "There is no unpaid bill for this amount — it may have been another UPI payment.", "इस राशि का कोई बिना भुगतान वाला बिल नहीं है — शायद कोई और UPI भुगतान था।", "Is amount ka koi unpaid bill nahi hai — shayad koi aur UPI payment tha."],
    ["Is din koi order cancel nahi hua. 🎉", "No order was cancelled on this day. 🎉", "इस दिन कोई ऑर्डर रद्द नहीं हुआ। 🎉", "Is din koi order cancel nahi hua. 🎉"],
    ["Item hidden from guests", "Item hidden from guests", "आइटम मेहमानों से छिपा दिया गया", "Item guests se hide kar diya"],
    ["Item is back on the menu", "Item is back on the menu", "आइटम मेन्यू में वापस आ गया", "Item menu me wapas aa gaya"],
    ["Item out of stock hai", "The item is out of stock", "आइटम स्टॉक में नहीं है", "Item out of stock hai"],
    ["Item-wise sales", "Item-wise sales", "आइटम-वार बिक्री", "Item-wise sales"],
    ["Join window khula hai — naya phone 5 min ke andar jud sakta hai.", "The join window is open — a new phone can join within 5 min.", "जुड़ने की अवधि खुली है — नया फ़ोन 5 मिनट के अंदर जुड़ सकता है।", "Join window khula hai — naya phone 5 min ke andar jud sakta hai."],
    ["Kitchen board", "Kitchen board", "रसोई बोर्ड", "Kitchen board"],
    ["Kitchen, floor and billing — sab ek jagah.", "Kitchen, floor and billing — all in one place.", "रसोई, फ़्लोर और बिलिंग — सब एक जगह।", "Kitchen, floor and billing — sab ek jagah."],
    ["Last SMS:", "Last SMS:", "आख़िरी SMS:", "Last SMS:"],
    ["Live KOT board", "Live KOT board", "लाइव KOT बोर्ड", "Live KOT board"],
    ["Loading admin…", "Loading admin…", "एडमिन लोड हो रहा है…", "Admin load ho raha hai…"],
    ["Loading…", "Loading…", "लोड हो रहा है…", "Load ho raha hai…"],
    ["Log in", "Log in", "लॉग इन करो", "Log in karo"],
    ["Log out", "Log out", "लॉग आउट करो", "Log out karo"],
    ["Mark ready", "Mark ready", "तैयार चिह्नित करो", "Ready mark karo"],
    ["Mark served", "Mark served", "परोसा गया चिह्नित करो", "Served mark karo"],
    ["Menu availability", "Menu availability", "मेन्यू उपलब्धता", "Menu availability"],
    ["Menu item added", "Menu item added", "मेन्यू आइटम जुड़ गया", "Menu item add ho gaya"],
    ["Naam + GST save karo", "Save name + GST", "नाम + GST सहेजो", "Naam + GST save karo"],
    ["Naam bill/receipt par chapega. GST rate bill me CGST+SGST aadha-aadha judta hai — jo rate lagu hai wahi rakho.", "The name will be printed on the bill/receipt. The GST rate is added to the bill split half and half as CGST+SGST — keep whichever rate applies.", "नाम बिल/रसीद पर छपेगा। GST दर बिल में CGST+SGST आधी-आधी जुड़ती है — जो दर लागू है वही रखो।", "Naam bill/receipt par chapega. GST rate bill me CGST+SGST aadha-aadha judta hai — jo rate lagu hai wahi rakho."],
    ["Naya phone allow ho gaya — guest refresh karke order kare", "New phone allowed — ask the guest to refresh and order", "नया फ़ोन स्वीकृत हो गया — मेहमान रिफ़्रेश करके ऑर्डर करे", "Naya phone allow ho gaya — guest refresh karke order kare"],
    ["Naya token ban gaya — forwarder app me update karo", "New token created — update it in the forwarder app", "नया टोकन बन गया — फ़ॉरवर्डर ऐप में अपडेट करो", "Naya token ban gaya — forwarder app me update karo"],
    ["Naya token banayein? Purana token turant band ho jayega — forwarder app me naya daalna padega.", "Create a new token? The old token will stop working immediately — you will need to enter the new one in the forwarder app.", "नया टोकन बनाएँ? पुराना टोकन तुरंत बंद हो जाएगा — फ़ॉरवर्डर ऐप में नया डालना पड़ेगा।", "Naya token banayein? Purana token turant band ho jayega — forwarder app me naya daalna padega."],
    ["New PIN", "New PIN", "नया PIN", "Naya PIN"],
    ["New table label", "New table label", "नया टेबल लेबल", "Naya table label"],
    ["No guests seated", "No guests seated", "कोई मेहमान नहीं बैठा", "Koi guest nahi baitha"],
    ["No orders on this date yet.", "No orders on this date yet.", "इस तारीख़ पर अभी कोई ऑर्डर नहीं है।", "Is date par abhi koi order nahi hai."],
    ["No orders yet for this session.", "No orders yet for this session.", "इस सत्र के लिए अभी कोई ऑर्डर नहीं है।", "Is session ke liye abhi koi order nahi hai."],
    ["Nothing here", "Nothing here", "यहाँ कुछ नहीं है", "Yahan kuchh nahi hai"],
    ["Occupied", "Occupied", "भरी हुई", "Occupied hai"],
    ["Online payments are not configured on this server.", "Online payments are not configured on this server.", "इस सर्वर पर ऑनलाइन भुगतान सेट नहीं है।", "Is server par online payment set nahi hai."],
    ["Open guest page", "Open guest page", "मेहमान पेज खोलो", "Guest page kholo"],
    ["Order aate hi yahan — Accept, prepare, ready.", "Orders appear here as soon as they arrive — Accept, prepare, ready.", "ऑर्डर आते ही यहाँ — Accept, prepare, ready.", "Order aate hi yahan — Accept, prepare, ready."],
    ["Order cancel ho gaya — reason record kar liya", "Order cancelled — the reason has been recorded", "ऑर्डर रद्द हो गया — कारण दर्ज कर लिया", "Order cancel ho gaya — reason record kar liya"],
    ["Order cancel karo", "Cancel the order", "ऑर्डर रद्द करो", "Order cancel karo"],
    ["Orders in kitchen", "Orders in kitchen", "रसोई में ऑर्डर", "Kitchen me orders"],
    ["Orders placed", "Orders placed", "दिए गए ऑर्डर", "Orders diye gaye"],
    ["Other hai to likho", "If it's other, write it", "अन्य है तो लिखो", "Other hai to likho"],
    ["PIN mode ON hai — table open karo, PIN guest ko batao, wo ek baar daal ke order karega.", "PIN mode is ON — open the table, tell the guest the PIN, and they will enter it once to order.", "PIN मोड चालू है — टेबल खोलो, PIN मेहमान को बताओ, वह एक बार डालकर ऑर्डर करेगा।", "PIN mode ON hai — table open karo, PIN guest ko batao, wo ek baar daal ke order karega."],
    ["PIN mode band hai", "PIN mode is off", "PIN मोड बंद है", "PIN mode band hai"],
    ["PIN mode chalu hai", "PIN mode is on", "PIN मोड चालू है", "PIN mode chalu hai"],
    ["Pakka? Guest ko message jayega ki payment nahi dikha.", "Are you sure? The guest will get a message that the payment was not seen.", "पक्का? मेहमान को संदेश जाएगा कि भुगतान नहीं दिखा।", "Pakka? Guest ko message jayega ki payment nahi dikha."],
    ["Parser test karo", "Test the parser", "पार्सर टेस्ट करो", "Parser test karo"],
    ["Parser test — sample SMS chipkao (kuchh confirm nahi hoga)", "Parser test — paste a sample SMS (nothing will be confirmed)", "पार्सर टेस्ट — नमूना SMS चिपकाओ (कुछ पुष्ट नहीं होगा)", "Parser test — sample SMS chipkao (kuchh confirm nahi hoga)"],
    ["Payment mil gaya — confirm", "Payment received — confirm", "भुगतान मिल गया — पुष्टि करो", "Payment mil gaya — confirm"],
    ["Payment nahi aaya", "Payment has not arrived", "भुगतान नहीं आया", "Payment nahi aaya"],
    ["Payment reject karein?\\n\\nOK = amount galat aaya hai\\nCancel = payment aaya hi nahi (phir confirm puchega)", "Reject the payment?\\n\\nOK = the amount received is wrong\\nCancel = the payment has not arrived at all (it will ask to confirm again)", "भुगतान अस्वीकार करें?\\n\\nOK = राशि ग़लत आई है\\nCancel = भुगतान आया ही नहीं (फिर पुष्टि पूछेगा)", "Payment reject karein?\\n\\nOK = amount galat aaya hai\\nCancel = payment aaya hi nahi (phir confirm puchega)"],
    ["Payment settings", "Payment settings", "भुगतान सेटिंग", "Payment settings"],
    ["Payment settings save ho gayi — customer bill screen par turant dikhegi", "Payment settings saved — they will show on the customer's bill screen right away", "भुगतान सेटिंग सहेज गई — ग्राहक की बिल स्क्रीन पर तुरंत दिखेगी", "Payment settings save ho gayi — customer bill screen par turant dikhegi"],
    ["Payment settings save karo", "Save payment settings", "भुगतान सेटिंग सहेजो", "Payment settings save karo"],
    ["Payment submitted. It confirms automatically once verified.", "Payment submitted. It confirms automatically once verified.", "भुगतान जमा हो गया। सत्यापन होते ही यह अपने आप पुष्ट हो जाएगा।", "Payment submit ho gaya. Verify hote hi apne aap confirm ho jayega."],
    ["Payment waiter/cashier collect karta hai.", "The waiter/cashier collects the payment.", "भुगतान वेटर/कैशियर वसूलता है।", "Payment waiter/cashier collect karta hai."],
    ["Pehle sample SMS chipkao", "First paste a sample SMS", "पहले नमूना SMS चिपकाओ", "Pehle sample SMS chipkao"],
    ["Permanent QR — print karke table par chipka do, bill ke baad bhi yahi chalega. Rotate sirf tab karo jab code leak/misuse ho.", "Permanent QR — print and stick it on the table; it will keep working even after the bill. Rotate it only if the code is leaked/misused.", "स्थायी QR — छापकर टेबल पर चिपका दो, बिल के बाद भी यही चलेगा। सिर्फ़ तब बदलो जब कोड लीक/दुरुपयोग हो।", "Permanent QR — print karke table par chipka do, bill ke baad bhi yahi chalega. Rotate sirf tab karo jab code leak/misuse ho."],
    ["Phone hamesha ON + internet par rakho, forwarder app ke liye battery optimization OFF karo.", "Always keep the phone ON and on the internet, and turn battery optimization OFF for the forwarder app.", "फ़ोन हमेशा चालू + इंटरनेट पर रखो, फ़ॉरवर्डर ऐप के लिए बैटरी ऑप्टिमाइज़ेशन बंद करो।", "Phone hamesha ON + internet par rakho, forwarder app ke liye battery optimization OFF karo."],
    ["PhonePe/GPay/Paytm me jo UPI ID dikhti hai wahi daalo. Khali chhoda to QR nahi dikhega.", "Enter the UPI ID shown in PhonePe/GPay/Paytm. If left blank, no QR will be shown.", "PhonePe/GPay/Paytm में जो UPI ID दिखती है वही डालो। खाली छोड़ा तो QR नहीं दिखेगा।", "PhonePe/GPay/Paytm me jo UPI ID dikhti hai wahi daalo. Khali chhoda to QR nahi dikhega."],
    ["Photo (optional) — upload ya https URL", "Photo (optional) — upload or https URL", "फ़ोटो (वैकल्पिक) — अपलोड या https URL", "Photo (optional) — upload ya https URL"],
    ["Photo lag gayi — customer menu me dikhegi", "Photo added — it will show on the customer menu", "फ़ोटो लग गई — ग्राहक मेन्यू में दिखेगी", "Photo lag gayi — customer menu me dikhegi"],
    ["Photo nahi doge to dish illustration lagega. Upload wali photo auto-compress ho jayegi.", "If you don't add a photo, a dish illustration will be used. An uploaded photo will be auto-compressed.", "फ़ोटो नहीं दोगे तो डिश का चित्र लगेगा। अपलोड वाली फ़ोटो अपने आप छोटी हो जाएगी।", "Photo nahi doge to dish illustration lagega. Upload wali photo auto-compress ho jayegi."],
    ["Photo padh nahi paya", "Could not read the photo", "फ़ोटो पढ़ नहीं पाया", "Photo padh nahi paya"],
    ["Play Store se koi SMS-forwarder app lagao (jaise \"SMS Forwarder\" / \"SMS to URL Forwarder\").", "Install an SMS-forwarder app from the Play Store (such as \"SMS Forwarder\" / \"SMS to URL Forwarder\").", "Play Store से कोई SMS-फ़ॉरवर्डर ऐप लगाओ (जैसे \"SMS Forwarder\" / \"SMS to URL Forwarder\")।", "Play Store se koi SMS-forwarder app lagao (jaise \"SMS Forwarder\" / \"SMS to URL Forwarder\")."],
    ["Popup blocked — allow popups to print", "Popup blocked — allow popups to print", "पॉपअप बंद है — छापने के लिए पॉपअप की अनुमति दो", "Popup blocked hai — print karne ke liye popup allow karo"],
    ["Prep (min)", "Prep (min)", "तैयारी (मिनट)", "Prep (min)"],
    ["Price (₹)", "Price (₹)", "कीमत (₹)", "Price (₹)"],
    ["Price updated", "Price updated", "कीमत अपडेट हो गई", "Price update ho gaya"],
    ["Print QR", "Print QR", "QR छापो", "QR print karo"],
    ["QR code unavailable", "QR code unavailable", "QR कोड उपलब्ध नहीं है", "QR code available nahi hai"],
    ["QR failed", "QR failed", "QR नहीं बना", "QR fail ho gaya"],
    ["Ready to serve", "Ready to serve", "परोसने के लिए तैयार", "Serve karne ke liye ready"],
    ["Reason likho…", "Write the reason…", "कारण लिखो…", "Reason likho…"],
    ["Reason zaroor chuno — customer ko bhi yahi dikhega aur day summary me record rahega.", "You must choose a reason — the customer will see the same, and it will be recorded in the day summary.", "कारण ज़रूर चुनो — ग्राहक को भी यही दिखेगा और दिन के सारांश में दर्ज रहेगा।", "Reason zaroor chuno — customer ko bhi yahi dikhega aur day summary me record rahega."],
    ["Receipt / print", "Receipt / print", "रसीद / छापो", "Receipt / print"],
    ["Report date", "Report date", "रिपोर्ट तारीख़", "Report date"],
    ["Restaurant ka naam", "Restaurant name", "रेस्टोरेंट का नाम", "Restaurant ka naam"],
    ["Restaurant ke Android phone par (jis par bank/UPI credit SMS aata hai) ek SMS-forwarder app lagao. Bank ka credit SMS aate hi TableTurn amount/UTR match karke payment", "Install an SMS-forwarder app on the restaurant's Android phone (the one that receives bank/UPI credit SMS). As soon as the bank's credit SMS arrives, TableTurn will match the amount/UTR and confirm the payment", "रेस्टोरेंट के Android फ़ोन पर (जिस पर बैंक/UPI जमा SMS आता है) एक SMS-फ़ॉरवर्डर ऐप लगाओ। बैंक का जमा SMS आते ही TableTurn राशि/UTR मिलाकर भुगतान", "Restaurant ke Android phone par (jis par bank/UPI credit SMS aata hai) ek SMS-forwarder app lagao. Bank ka credit SMS aate hi TableTurn amount/UTR match karke payment"],
    ["Restaurant naam + GST", "Restaurant name + GST", "रेस्टोरेंट नाम + GST", "Restaurant naam + GST"],
    ["Restaurant naam + GST save ho gaya ✓", "Restaurant name + GST saved ✓", "रेस्टोरेंट नाम + GST सहेज गया ✓", "Restaurant naam + GST save ho gaya ✓"],
    ["Revenue (Rs)", "Revenue (Rs)", "आय (Rs)", "Revenue (Rs)"],
    ["Revenue by hour (IST)", "Revenue by hour (IST)", "प्रति घंटा आय (IST)", "Har ghante ki revenue (IST)"],
    ["Revenue collected (incl. GST)", "Revenue collected (incl. GST)", "वसूली गई आय (GST सहित)", "Collect hui revenue (GST ke saath)"],
    ["Running total", "Running total", "चालू कुल", "Running total"],
    ["Running total (floor)", "Running total (floor)", "चालू कुल (फ़्लोर)", "Running total (floor)"],
    ["SMS me nahi tha", "It was not in the SMS", "SMS में नहीं था", "SMS me nahi tha"],
    ["SMS time", "SMS time", "SMS समय", "SMS time"],
    ["Same amount wale bill — sahi table confirm karo:", "Bills with the same amount — confirm the correct table:", "एक ही राशि वाले बिल — सही टेबल की पुष्टि करो:", "Same amount wale bill — sahi table confirm karo:"],
    ["Scan to see the menu &amp; order — no app needed", "Scan to see the menu & order — no app needed", "मेन्यू देखने और ऑर्डर करने के लिए स्कैन करो — कोई ऐप नहीं चाहिए", "Menu dekhne aur order karne ke liye scan karo — koi app nahi chahiye"],
    ["Seated", "Seated", "बैठे हैं", "Seated hain"],
    ["Secret token (header: x-tableturn-token)", "Secret token (header: x-tableturn-token)", "गुप्त टोकन (header: x-tableturn-token)", "Secret token (header: x-tableturn-token)"],
    ["Session expire ho gaya — dobara login karo.", "Session expired — log in again.", "सत्र समाप्त हो गया — दोबारा लॉग इन करो।", "Session expire ho gaya — dobara login karo."],
    ["Spice (0-3)", "Spice (0-3)", "तीखापन (0-3)", "Spice (0-3)"],
    ["Staff login", "Staff login", "स्टाफ़ लॉगिन", "Staff login"],
    ["Staff views", "Staff views", "स्टाफ़ दृश्य", "Staff views"],
    ["Start preparing", "Start preparing", "बनाना शुरू करो", "Banana shuru karo"],
    ["Subtotal before GST", "Subtotal before GST", "GST से पहले उप-कुल", "GST se pehle subtotal"],
    ["Table PIN", "Table PIN", "टेबल PIN", "Table PIN"],
    ["Table PIN mode OFF — seedha QR order chalega", "Table PIN mode OFF — direct QR ordering will work", "टेबल PIN मोड बंद — सीधा QR ऑर्डर चलेगा", "Table PIN mode OFF — seedha QR order chalega"],
    ["Table PIN mode ON — staff table open karke PIN dega", "Table PIN mode ON — staff will open the table and give the PIN", "टेबल PIN मोड चालू — स्टाफ़ टेबल खोलकर PIN देगा", "Table PIN mode ON — staff table open karke PIN dega"],
    ["Table QR print karo, menu aur price yahin se badlo.", "Print table QRs, and change the menu and prices from here.", "टेबल QR छापो, मेन्यू और कीमत यहीं से बदलो।", "Table QR print karo, menu aur price yahin se badlo."],
    ["Table added", "Table added", "टेबल जुड़ गई", "Table add ho gayi"],
    ["Table security", "Table security", "टेबल सुरक्षा", "Table security"],
    ["Table tap karo — orders, bill aur payment sab andar.", "Tap a table — orders, bill and payment are all inside.", "टेबल दबाओ — ऑर्डर, बिल और भुगतान सब अंदर।", "Table tap karo — orders, bill aur payment sab andar."],
    ["TableTurn day summary", "TableTurn day summary", "TableTurn दिन का सारांश", "TableTurn din ka summary"],
    ["Tables &amp; QR codes", "Tables & QR codes", "टेबल और QR कोड", "Tables aur QR codes"],
    ["Tables occupied", "Tables occupied", "भरी हुई टेबल", "Occupied tables"],
    ["This table is free. Guests order by scanning its QR code.", "This table is free. Guests order by scanning its QR code.", "यह टेबल खाली है। मेहमान इसका QR कोड स्कैन करके ऑर्डर करते हैं।", "Ye table khali hai. Guest iska QR code scan karke order karte hain."],
    ["Token regenerate", "Regenerate token", "टोकन दोबारा बनाओ", "Token regenerate karo"],
    ["Turn", "Turn", "टर्न", "Turn"],
    ["Type", "Type", "प्रकार", "Type"],
    ["UPI (Rs)", "UPI (Rs)", "UPI (Rs)", "UPI (Rs)"],
    ["UPI mila — confirm", "UPI payment received — confirm", "UPI मिला — पुष्टि करो", "UPI mila — confirm"],
    ["URL me upar wala webhook URL, method POST, header", "In the URL, enter the webhook URL above, method POST, header", "URL में ऊपर वाला webhook URL, method POST, header", "URL me upar wala webhook URL, method POST, header"],
    ["UTR (optional, 12 digit)", "UTR (optional, 12 digit)", "UTR (वैकल्पिक, 12 अंक)", "UTR (optional, 12 digit)"],
    ["Verify karo", "Verify", "सत्यापित करो", "Verify karo"],
    ["Wapas", "Back", "वापस", "Wapas"],
    ["Webhook URL (forwarder app me daalo)", "Webhook URL (enter it in the forwarder app)", "Webhook URL (फ़ॉरवर्डर ऐप में डालो)", "Webhook URL (forwarder app me daalo)"],
    ["Ye sirf jaankari hai — plan/amount owner set karta hai, yahan se badla nahi ja sakta.", "This is for information only — the owner sets the plan/amount; it cannot be changed from here.", "यह सिर्फ़ जानकारी है — प्लान/राशि मालिक तय करता है, यहाँ से बदला नहीं जा सकता।", "Ye sirf jaankari hai — plan/amount owner set karta hai, yahan se badla nahi ja sakta."],
    ["Ye token sirf admin ko dikhta hai. Kisi ko mat bhejo — leak ho jaye to regenerate karo.", "This token is visible only to the admin. Do not send it to anyone — if it leaks, regenerate it.", "यह टोकन सिर्फ़ एडमिन को दिखता है। किसी को मत भेजो — लीक हो जाए तो दोबारा बनाओ।", "Ye token sirf admin ko dikhta hai. Kisi ko mat bhejo — leak ho jaye to regenerate karo."],
    ["Zyada time lag raha tha", "It was taking too long", "ज़्यादा समय लग रहा था", "Zyada time lag raha tha"],
    ["abhi koi SMS nahi aaya", "no SMS has arrived yet", "अभी कोई SMS नहीं आया", "abhi koi SMS nahi aaya"],
    ["guest ne nahi diya", "the guest did not give it", "मेहमान ने नहीं दिया", "guest ne nahi diya"],
    ["kar dega. Match pakka na ho to staff ko evidence dikhega — manual confirm hamesha chalega.", "will confirm it. If the match is not certain, staff will see the evidence — manual confirmation will always work.", "कर देगा। मैच पक्का न हो तो स्टाफ़ को सबूत दिखेगा — हाथ से पुष्टि हमेशा चलेगी।", "kar dega. Match pakka na ho to staff ko evidence dikhega — manual confirm hamesha chalega."],
    ["khud confirm", "Self-confirmed", "खुद पुष्टि", "khud confirm"],
    ["me secret token.", "the secret token in it.", "में गुप्त टोकन।", "me secret token."],
    ["· OFF", "· OFF", "· OFF", "· OFF"],
    ["· ON", "· ON", "· ON", "· ON"],
    ["● Restaurant staff", "● Restaurant staff", "● रेस्टोरेंट स्टाफ़", "● Restaurant staff"],
    ["⚠ New table session — pehle table par guest confirm karo, phir Accept dabao", "⚠ New table session — first confirm the guest at the table, then tap Accept", "⚠ नया टेबल सत्र — पहले टेबल पर मेहमान की पुष्टि करो, फिर Accept दबाओ", "⚠ New table session — pehle table par guest confirm karo, phir Accept dabao"],
    ["✗ Ye credit SMS nahi laga (debit/OTP/promo ignore hota hai). Asli bank credit SMS chipka ke dekho.", "✗ This did not look like a credit SMS (debit/OTP/promo are ignored). Paste a real bank credit SMS and try.", "✗ यह जमा SMS नहीं लगा (डेबिट/OTP/प्रचार अनदेखा होता है)। असली बैंक जमा SMS चिपकाकर देखो।", "✗ Ye credit SMS nahi laga (debit/OTP/promo ignore hota hai). Asli bank credit SMS chipka ke dekho."],
    ["⬇ CSV download", "⬇ CSV download", "⬇ CSV डाउनलोड", "⬇ CSV download"],
    ["💸 Guest ne UPI payment bataya hai", "💸 The guest has reported a UPI payment", "💸 मेहमान ने UPI भुगतान बताया है", "💸 Guest ne UPI payment bataya hai"],
    ["💸 Payment collect karo", "💸 Collect the payment", "💸 भुगतान वसूलो", "💸 Payment collect karo"],
    ["💸 UPI payment claim aaya hai — verify karo", "💸 A UPI payment claim has arrived — verify it", "💸 UPI भुगतान का दावा आया है — सत्यापित करो", "💸 UPI payment claim aaya hai — verify karo"],
    ["📱 Scan karke order karo", "📱 Scan to order", "📱 स्कैन करके ऑर्डर करो", "📱 Scan karke order karo"],
    ["🔍 Menu item search karo…", "🔍 Search menu items…", "🔍 मेन्यू आइटम खोजो…", "🔍 Menu item search karo…"],
    ["🖨 Print", "🖨 Print", "🖨 छापो", "🖨 Print"],
    ["🖨 Print all table QRs (A4 sheet)", "🖨 Print all table QRs (A4 sheet)", "🖨 सभी टेबल QR छापो (A4 शीट)", "🖨 Saare table QR print karo (A4 sheet)"],
    ["(password jo tumne diya wahi — restaurant ko safe tareeke se do)", "(the same password you entered — share it with the restaurant securely)", "(वही पासवर्ड जो आपने दिया है — उसे रेस्टोरेंट को सुरक्षित तरीके से दें)", "(password jo tumne diya wahi — restaurant ko safe tareeke se do)"],
    ["+ Naya restaurant", "+ New restaurant", "+ नया रेस्टोरेंट", "+ Naya restaurant"],
    ["Aaj hi table par QR chipkao.", "Put the QR on your tables today itself.", "आज ही टेबल पर QR लगाइए।", "Aaj hi table par QR chipkao."],
    ["Aaj ka menu", "Today's menu", "आज का मेनू", "Aaj ka menu"],
    ["Aaj ke orders", "Today's orders", "आज के ऑर्डर", "Aaj ke orders"],
    ["Aaj ki sale (sab)", "Today's sales (all)", "आज की बिक्री (सभी)", "Aaj ki sale (sab)"],
    ["Aaj:", "Today:", "आज:", "Aaj:"],
    ["Abhi koi restaurant nahi hai. “Naya restaurant” se pehla onboard karo.", "There are no restaurants yet. Onboard the first one with “New restaurant”.", "अभी कोई रेस्टोरेंट नहीं है। “नया रेस्टोरेंट” से पहला ऑनबोर्ड करें।", "Abhi koi restaurant nahi hai. “Naya restaurant” se pehla onboard karo."],
    ["Accept → Preparing → Ready. Guest apna order live dekhta hai, waiter ko bulana nahi padta.", "Accept → Preparing → Ready. Guests track their order live, with no need to call a waiter.", "Accept → Preparing → Ready। गेस्ट अपना ऑर्डर लाइव देखता है, वेटर को बुलाना नहीं पड़ता।", "Accept → Preparing → Ready. Guest apna order live dekhta hai, waiter ko bulana nahi padta."],
    ["Active restaurants", "Active restaurants", "सक्रिय रेस्टोरेंट", "Active restaurants"],
    ["Add +", "Add +", "जोड़ें +", "Add karo +"],
    ["Admin email", "Admin email", "एडमिन ईमेल", "Admin email"],
    ["Admin login:", "Admin login:", "एडमिन लॉगिन:", "Admin login:"],
    ["Admin password (min 8)", "Admin password (min 8)", "एडमिन पासवर्ड (कम से कम 8)", "Admin password (min 8)"],
    ["Admin password reset", "Admin password reset", "एडमिन पासवर्ड रीसेट", "Admin password reset"],
    ["Agla step: admin se menu + photo lagwao, phir staff Admin tab se QR print karke table par lagao.", "Next step: have the admin add the menu and photos, then staff can print the QR codes from the Admin tab and put them on the tables.", "अगला कदम: एडमिन से मेनू और फोटो लगवाइए, फिर स्टाफ Admin टैब से QR प्रिंट करके टेबल पर लगाए।", "Agla step: admin se menu + photo lagwao, phir staff Admin tab se QR print karke table par lagao."],
    ["Bill with GST", "Bill with GST", "GST के साथ बिल", "GST ke saath bill"],
    ["Busy time par PIN mode ON karo: staff table open karke 4-digit PIN dega, guest ek baar daalega. PIN QR par print nahi hota, har session naya banta hai.", "Turn PIN mode ON during busy hours: staff open the table and share a 4-digit PIN, which the guest enters once. The PIN is never printed on the QR, and a new one is created for every session.", "व्यस्त समय में PIN मोड ON करें: स्टाफ टेबल खोलकर 4 अंकों का PIN देगा, गेस्ट उसे एक बार डालेगा। PIN QR पर प्रिंट नहीं होता, हर सेशन के लिए नया बनता है।", "Busy time par PIN mode ON karo: staff table open karke 4-digit PIN dega, guest ek baar daalega. PIN QR par print nahi hota, har session naya banta hai."],
    ["CGST/SGST automatic split. Cash ya online, day summary me sab jama.", "CGST/SGST split automatically. Cash or online, everything adds up in the day summary.", "CGST/SGST अपने आप बँट जाता है। कैश हो या ऑनलाइन, सब कुछ दिन के सारांश में जुड़ जाता है।", "CGST/SGST automatic split. Cash ya online, day summary me sab jama."],
    ["Cash counter par ya online — payment webhook se confirm hota hai, browser ke bharose nahi.", "At the cash counter or online — payment is confirmed by webhook, not left to the browser.", "कैश काउंटर पर या ऑनलाइन — पेमेंट वेबहुक से कन्फर्म होता है, ब्राउज़र के भरोसे नहीं।", "Cash counter par ya online — payment webhook se confirm hota hai, browser ke bharose nahi."],
    ["Cashier bill banata hai; CGST aur SGST paisa-to-paisa split, koi manual hisaab nahi.", "The cashier makes the bill; CGST and SGST split to the last paisa, with no manual calculations.", "कैशियर बिल बनाता है; CGST और SGST पैसे-पैसे तक बँट जाते हैं, कोई मैनुअल हिसाब नहीं।", "Cashier bill banata hai; CGST aur SGST paisa-to-paisa split, koi manual hisaab nahi."],
    ["Chhota restaurant,", "A small restaurant,", "छोटा रेस्टोरेंट,", "Chhota restaurant,"],
    ["Creamy tomato-butter gravy, soft paneer.", "Creamy tomato-butter gravy with soft paneer.", "क्रीमी टमाटर-मक्खन ग्रेवी, नरम पनीर।", "Creamy tomato-butter gravy, soft paneer."],
    ["Crisp dosa, sambar aur coconut chutney.", "Crisp dosa with sambar and coconut chutney.", "कुरकुरा डोसा, सांबर और नारियल की चटनी।", "Crisp dosa, sambar aur coconut chutney."],
    ["Delicious dikhega,", "It will look delicious,", "स्वादिष्ट दिखेगा,", "Delicious dikhega,"],
    ["Demo logins: admin / waiter / kitchen / cashier @tableturn.demo, password demo1234.", "Demo logins: admin / waiter / kitchen / cashier @tableturn.demo, password demo1234.", "डेमो लॉगिन: admin / waiter / kitchen / cashier @tableturn.demo, पासवर्ड demo1234।", "Demo logins: admin / waiter / kitchen / cashier @tableturn.demo, password demo1234."],
    ["Demo ready hai — admin login karo, A4 sheet print karo, aur pehla order live dekho.", "The demo is ready — log in as admin, print the A4 sheet, and watch the first order come in live.", "डेमो तैयार है — एडमिन लॉगिन करें, A4 शीट प्रिंट करें, और पहला ऑर्डर लाइव देखें।", "Demo ready hai — admin login karo, A4 sheet print karo, aur pehla order live dekho."],
    ["Disable karo", "Disable", "बंद करें", "Disable karo"],
    ["Dum-cooked basmati, raita ke saath.", "Dum-cooked basmati, served with raita.", "दम पर पकी बासमती, रायते के साथ।", "Dum-cooked basmati, raita ke saath."],
    ["Dusri table se QR scan karke", "By scanning the QR from another table", "दूसरी टेबल से QR स्कैन करके", "Dusri table se QR scan karke"],
    ["Enable karo", "Enable", "चालू करें", "Enable karo"],
    ["Every table has its own QR code. Scanning it opens that table's menu, live order tracking, and the bill when it's ready.", "Every table has its own QR code. Scanning it opens that table's menu, live order tracking, and the bill when it's ready.", "हर टेबल का अपना QR कोड होता है। उसे स्कैन करने से उस टेबल का मेनू, लाइव ऑर्डर ट्रैकिंग और बिल तैयार होने पर बिल खुलता है।", "Har table ka apna QR code hota hai. Use scan karne se us table ka menu, live order tracking aur bill ready hone par bill khulta hai."],
    ["Fake order protection", "Fake order protection", "फर्जी ऑर्डर से सुरक्षा", "Fake order se protection"],
    ["First-order verify", "First-order verification", "पहले ऑर्डर की पुष्टि", "Pehle order ki verify"],
    ["Floor &amp; billing", "Floor &amp; billing", "फ्लोर और बिलिंग", "Floor aur billing"],
    ["For guests", "For guests", "गेस्ट के लिए", "Guests ke liye"],
    ["For staff", "For staff", "स्टाफ के लिए", "Staff ke liye"],
    ["GST % (0 = GST nahi)", "GST % (0 = no GST)", "GST % (0 = GST नहीं)", "GST % (0 = GST nahi)"],
    ["GST bill, sahi hisaab", "GST bill, correct accounts", "GST बिल, सही हिसाब", "GST bill, sahi hisaab"],
    ["Garam jamun, rose-cardamom syrup.", "Warm jamun in rose-cardamom syrup.", "गरम जामुन, गुलाब-इलायची की चाशनी।", "Garam jamun, rose-cardamom syrup."],
    ["Guest orders", "Guest orders", "गेस्ट ऑर्डर", "Guest orders"],
    ["Guests scan the QR code on their table and order from their phone — no app, no signup. The order appears on the kitchen board in real time and ends as a GST bill, paid online or in cash.", "Guests scan the QR code on their table and order from their phone — no app, no signup. The order appears on the kitchen board in real time and ends as a GST bill, paid online or in cash.", "गेस्ट अपनी टेबल का QR कोड स्कैन करके फोन से ऑर्डर करते हैं — कोई ऐप नहीं, कोई साइनअप नहीं। ऑर्डर उसी समय किचन बोर्ड पर दिखता है और अंत में GST बिल बनता है, जिसका भुगतान ऑनलाइन या कैश में होता है।", "Guests apni table ka QR code scan karke phone se order karte hain — no app, no signup. Order usi time kitchen board par dikhta hai aur aakhir me GST bill banta hai, payment online ya cash me hota hai."],
    ["Har table ka apna QR — ek baar print karke chipka do. Bill ke baad bhi wahi chalega, leak ho to Change QR.", "Every table has its own QR — print it once and stick it on. The same one keeps working after the bill, and if it leaks, use Change QR.", "हर टेबल का अपना QR है — एक बार प्रिंट करके लगा दीजिए। बिल के बाद भी वही चलेगा, और लीक हो जाए तो Change QR करें।", "Har table ka apna QR — ek baar print karke chipka do. Bill ke baad bhi wahi chalega, leak ho to Change QR."],
    ["Har table ka pehla order kitchen board par bade table number ke saath highlight hota hai — waiter table confirm karke hi Accept dabata hai.", "Each table's first order is highlighted on the kitchen board with a large table number — the waiter confirms the table before tapping Accept.", "हर टेबल का पहला ऑर्डर किचन बोर्ड पर बड़े टेबल नंबर के साथ हाइलाइट होता है — वेटर टेबल की पुष्टि करके ही Accept दबाता है।", "Har table ka pehla order kitchen board par bade table number ke saath highlight hota hai — waiter table confirm karke hi Accept dabata hai."],
    ["How an order flows", "How an order flows", "ऑर्डर कैसे आगे बढ़ता है", "Order kaise aage badhta hai"],
    ["How it works", "How it works", "यह कैसे काम करता है", "Ye kaise kaam karta hai"],
    ["Indian thali with biryani, curries and naan", "Indian thali with biryani, curries and naan", "बिरयानी, सब्ज़ियों और नान के साथ भारतीय थाली", "Biryani, curries aur naan ke saath Indian thali"],
    ["Kaunsi table free, kaunsi occupied, running total kitna — sab ek screen par.", "Which tables are free, which are occupied, and what the running total is — all on one screen.", "कौन सी टेबल खाली है, कौन सी भरी है, और चल रहा कुल कितना है — सब एक स्क्रीन पर।", "Kaunsi table free, kaunsi occupied, running total kitna — sab ek screen par."],
    ["Kitchen board, floor and billing, day summary, and table QR codes — each role sees exactly what it needs.", "Kitchen board, floor and billing, day summary, and table QR codes — each role sees exactly what it needs.", "किचन बोर्ड, फ्लोर और बिलिंग, दिन का सारांश और टेबल QR कोड — हर भूमिका को वही दिखता है जिसकी उसे ज़रूरत है।", "Kitchen board, floor aur billing, din ki summary aur table QR codes — har role ko wahi dikhta hai jiski use zaroorat hai."],
    ["Kitchen works it", "The kitchen prepares it", "किचन इसे तैयार करता है", "Kitchen ise taiyaar karta hai"],
    ["Kitchen, waiter, cashier, admin — har kisi ko sirf uska kaam dikhta hai.", "Kitchen, waiter, cashier, admin — everyone sees only their own work.", "किचन, वेटर, कैशियर, एडमिन — हर किसी को सिर्फ़ अपना काम दिखता है।", "Kitchen, waiter, cashier, admin — har kisi ko sirf uska kaam dikhta hai."],
    ["Live kitchen board", "Live kitchen board", "लाइव किचन बोर्ड", "Live kitchen board"],
    ["Monthly subscription amount ₹ me (khali = free/trial, amount unset):", "Monthly subscription amount in ₹ (blank = free/trial, amount unset):", "मासिक सब्सक्रिप्शन राशि ₹ में (खाली = मुफ़्त/ट्रायल, राशि तय नहीं):", "Monthly subscription amount ₹ me (khali = free/trial, amount unset):"],
    ["Naya restaurant onboard karo", "Onboard a new restaurant", "नया रेस्टोरेंट ऑनबोर्ड करें", "Naya restaurant onboard karo"],
    ["New order · Table T3", "New order · Table T3", "नया ऑर्डर · टेबल T3", "Naya order · Table T3"],
    ["New → Accepted → Preparing → Ready. Order aate hi board par, sound-free pulse ke saath.", "New → Accepted → Preparing → Ready. Orders appear on the board the moment they arrive, with a silent pulse.", "New → Accepted → Preparing → Ready। ऑर्डर आते ही बोर्ड पर दिखता है, बिना आवाज़ की धड़कन के साथ।", "New → Accepted → Preparing → Ready. Order aate hi board par, sound-free pulse ke saath."],
    ["Open staff app", "Open staff app", "स्टाफ ऐप खोलें", "Staff app kholo"],
    ["Open staff app →", "Open staff app →", "स्टाफ ऐप खोलें →", "Staff app kholo →"],
    ["Optional Table PIN", "Optional Table PIN", "वैकल्पिक टेबल PIN", "Optional Table PIN"],
    ["Owner login", "Owner login", "मालिक लॉगिन", "Owner login"],
    ["Paid, verified", "Paid, verified", "भुगतान हो गया, सत्यापित", "Paid, verified"],
    ["Paper KOTs,", "Paper KOTs,", "कागज़ के KOT,", "Paper KOTs,"],
    ["Payment kaise mila? (UPI / cash / note):", "How was the payment received? (UPI / cash / note):", "भुगतान कैसे मिला? (UPI / कैश / नोट):", "Payment kaise mila? (UPI / cash / note):"],
    ["Pehla phone jo order karega, session usi se lock ho jayega. Dusra phone wahi QR scan kare to order nahi hoga — staff \"Allow new device\" kare tabhi judega.", "The first phone to order locks the session to itself. If another phone scans the same QR, it cannot order — it can only join after staff tap \"Allow new device\".", "जो फोन पहले ऑर्डर करेगा, सेशन उसी से लॉक हो जाएगा। दूसरा फोन वही QR स्कैन करे तो ऑर्डर नहीं होगा — स्टाफ \"Allow new device\" करे तभी जुड़ेगा।", "Pehla phone jo order karega, session usi se lock ho jayega. Dusra phone wahi QR scan kare to order nahi hoga — staff \"Allow new device\" kare tabhi judega."],
    ["Permanent table QR", "Permanent table QR", "स्थायी टेबल QR", "Permanent table QR"],
    ["Plan badlo", "Change plan", "प्लान बदलें", "Plan badlo"],
    ["Plan status", "Plan status", "प्लान की स्थिति", "Plan status"],
    ["Plan status likho (trial / active / paused):", "Enter the plan status (trial / active / paused):", "प्लान की स्थिति लिखें (trial / active / paused):", "Plan status likho (trial / active / paused):"],
    ["Plan update ho gaya", "Plan updated", "प्लान अपडेट हो गया", "Plan update ho gaya"],
    ["QR ordering &amp; kitchen display for small restaurants.", "QR ordering &amp; kitchen display for small restaurants.", "छोटे रेस्टोरेंट के लिए QR ऑर्डरिंग और किचन डिस्प्ले।", "Chhote restaurants ke liye QR ordering aur kitchen display."],
    ["Receipt Torn — ready to print a fresh copy", "Receipt Torn — ready to print a fresh copy", "रसीद फट गई — नई प्रति प्रिंट करने के लिए तैयार", "Receipt phat gayi — nayi copy print karne ke liye ready"],
    ["Renewal / next due date (YYYY-MM-DD, khali chalega):", "Renewal / next due date (YYYY-MM-DD, may be left blank):", "नवीनीकरण / अगली देय तिथि (YYYY-MM-DD, खाली छोड़ सकते हैं):", "Renewal / next due date (YYYY-MM-DD, khali chalega):"],
    ["Renewal due hai — restaurant band nahi hua, sirf warning hai.", "Renewal is due — the restaurant has not been shut down, this is only a warning.", "नवीनीकरण देय है — रेस्टोरेंट बंद नहीं हुआ है, यह सिर्फ़ चेतावनी है।", "Renewal due hai — restaurant band nahi hua, sirf warning hai."],
    ["Restaurant + tables (QR ke saath) + admin login ek saath ban jayega. Admin password restaurant ko safe tareeke se do — demo password kabhi nahi.", "The restaurant, tables (with QR codes) and admin login are created together. Share the admin password with the restaurant securely — never share the demo password.", "रेस्टोरेंट, टेबल (QR के साथ) और एडमिन लॉगिन एक साथ बन जाएँगे। एडमिन पासवर्ड रेस्टोरेंट को सुरक्षित तरीके से दें — डेमो पासवर्ड कभी नहीं।", "Restaurant + tables (QR ke saath) + admin login ek saath ban jayega. Admin password restaurant ko safe tareeke se do — demo password kabhi nahi."],
    ["Restaurant banao", "Create restaurant", "रेस्टोरेंट बनाएँ", "Restaurant banao"],
    ["Restaurant ke liye sab kuchh", "Everything for your restaurant", "रेस्टोरेंट के लिए सब कुछ", "Restaurant ke liye sab kuchh"],
    ["Restaurant naam", "Restaurant name", "रेस्टोरेंट का नाम", "Restaurant ka naam"],
    ["Restaurant onboard ho gaya", "Restaurant onboarded", "रेस्टोरेंट ऑनबोर्ड हो गया", "Restaurant onboard ho gaya"],
    ["Revenue, bills, average bill, hour-wise chart aur item-wise sales — din band karne se pehle pura hisaab.", "Revenue, bills, average bill, hourly chart and item-wise sales — the full account before you close the day.", "आय, बिल, औसत बिल, घंटे के हिसाब से चार्ट और आइटम के हिसाब से बिक्री — दिन बंद करने से पहले पूरा हिसाब।", "Revenue, bills, average bill, hour-wise chart aur item-wise sales — din band karne se pehle pura hisaab."],
    ["Role (admin / waiter / kitchen / cashier):", "Role (admin / waiter / kitchen / cashier):", "भूमिका (admin / waiter / kitchen / cashier):", "Role (admin / waiter / kitchen / cashier):"],
    ["Role-wise login", "Role-wise login", "भूमिका के अनुसार लॉगिन", "Role-wise login"],
    ["Saath me per-phone rate limit, double-tap duplicate guard, aur staff ek tap me fake session band karke table free kar sakta hai.", "Plus a per-phone rate limit, a double-tap duplicate guard, and staff can end a fake session and free the table in one tap.", "साथ में हर फोन पर दर सीमा, डबल-टैप से दोहरा ऑर्डर रोकने की सुरक्षा, और स्टाफ एक टैप में फर्जी सेशन बंद करके टेबल खाली कर सकता है।", "Saath me per-phone rate limit, double-tap duplicate guard, aur staff ek tap me fake session band karke table free kar sakta hai."],
    ["Sab ek flow me.", "Everything in one flow.", "सब एक ही प्रवाह में।", "Sab ek flow me."],
    ["Sab restaurants, aaj ki sale ke saath.", "All restaurants, with today's sales.", "सभी रेस्टोरेंट, आज की बिक्री के साथ।", "Sab restaurants, aaj ki sale ke saath."],
    ["Scan karke order karo — no app, no signup.", "Scan and order — no app, no signup.", "स्कैन करके ऑर्डर करें — कोई ऐप नहीं, कोई साइनअप नहीं।", "Scan karke order karo — no app, no signup."],
    ["Scan. Order. Kitchen. Bill.", "Scan. Order. Kitchen. Bill.", "स्कैन। ऑर्डर। किचन। बिल।", "Scan. Order. Kitchen. Bill."],
    ["Session lock", "Session lock", "सेशन लॉक", "Session lock"],
    ["Sirf owner ke liye. Restaurant staff yahan login nahi kar sakte.", "For the owner only. Restaurant staff cannot log in here.", "सिर्फ़ मालिक के लिए। रेस्टोरेंट स्टाफ यहाँ लॉगिन नहीं कर सकते।", "Sirf owner ke liye. Restaurant staff yahan login nahi kar sakte."],
    ["Staff add karo", "Add staff", "स्टाफ जोड़ें", "Staff add karo"],
    ["Staff email:", "Staff email:", "स्टाफ ईमेल:", "Staff email:"],
    ["Staff login ban gaya", "Staff login created", "स्टाफ लॉगिन बन गया", "Staff login ban gaya"],
    ["Staff login page:", "Staff login page:", "स्टाफ लॉगिन पेज:", "Staff login page:"],
    ["Staff password (min 8 characters):", "Staff password (min 8 characters):", "स्टाफ पासवर्ड (कम से कम 8 अक्षर):", "Staff password (min 8 characters):"],
    ["Start demo →", "Start demo →", "डेमो शुरू करें →", "Demo shuru karo →"],
    ["Status (trial / active / expired / paused):", "Status (trial / active / expired / paused):", "स्थिति (trial / active / expired / paused):", "Status (trial / active / expired / paused):"],
    ["Subscription paid mark karo", "Mark subscription as paid", "सब्सक्रिप्शन को भुगतान किया हुआ चिह्नित करें", "Subscription paid mark karo"],
    ["Subscription set karo", "Set subscription", "सब्सक्रिप्शन तय करें", "Subscription set karo"],
    ["Subscription update ho gaya", "Subscription updated", "सब्सक्रिप्शन अपडेट हो गया", "Subscription update ho gaya"],
    ["Subscription:", "Subscription:", "सब्सक्रिप्शन:", "Subscription:"],
    ["Table ka QR scan, menu se pick karo, kitchen ke liye note add karo, order place.", "Scan the table QR, pick from the menu, add a note for the kitchen, and place the order.", "टेबल का QR स्कैन करें, मेनू से चुनें, किचन के लिए नोट जोड़ें और ऑर्डर करें।", "Table ka QR scan karo, menu se pick karo, kitchen ke liye note add karo, order place karo."],
    ["TableTurn — QR ordering &amp; kitchen display for small restaurants", "TableTurn — QR ordering &amp; kitchen display for small restaurants", "TableTurn — छोटे रेस्टोरेंट के लिए QR ऑर्डरिंग और किचन डिस्प्ले", "TableTurn — chhote restaurants ke liye QR ordering aur kitchen display"],
    ["Tables kitni?", "How many tables?", "कितनी टेबल?", "Tables kitni?"],
    ["Trying the demo? Log in as admin and open any table's guest page from the Admin tab.", "Trying the demo? Log in as admin and open any table's guest page from the Admin tab.", "डेमो आज़मा रहे हैं? एडमिन के रूप में लॉगिन करें और Admin टैब से किसी भी टेबल का गेस्ट पेज खोलें।", "Demo try kar rahe ho? Admin login karo aur Admin tab se kisi bhi table ka guest page kholo."],
    ["Ye demo menu hai — admin apne dishes, price aur availability kabhi bhi badal sakta hai.", "This is a demo menu — the admin can change dishes, prices and availability at any time.", "यह डेमो मेनू है — एडमिन अपने व्यंजन, कीमत और उपलब्धता कभी भी बदल सकता है।", "Ye demo menu hai — admin apne dishes, price aur availability kabhi bhi badal sakta hai."],
    ["amount set nahi (free/trial)", "amount not set (free/trial)", "राशि तय नहीं (मुफ़्त/ट्रायल)", "amount set nahi (free/trial)"],
    ["bada system.", "a big system.", "बड़ा सिस्टम।", "bada system."],
    ["dishes on menu", "dishes on menu", "मेनू में व्यंजन", "menu me dishes"],
    ["fake order? Nahi chalega.", "fake order? Not a chance.", "फर्जी ऑर्डर? नहीं चलेगा।", "fake order? Nahi chalega."],
    ["guest app needed", "guest app needed", "गेस्ट ऐप की ज़रूरत", "guest app ki zaroorat"],
    ["guest favourite", "guest favourite", "गेस्ट की पसंद", "guest ki pasand"],
    ["retired.", "retired.", "बंद।", "retired."],
    ["staff roles", "staff roles", "स्टाफ भूमिकाएँ", "staff roles"],
    ["tables ready", "tables ready", "टेबल तैयार", "tables ready"],
    ["to order bhi hoga.", "orders will follow too.", "तो ऑर्डर भी होगा।", "to order bhi hoga."],
    ["· GST", "· GST", "· GST", "· GST"],
    ["· Menu items", "· Menu items", "· मेनू आइटम", "· Menu items"],
    ["· Staff", "· Staff", "· स्टाफ", "· Staff"],
    ["· sale", "· sales", "· बिक्री", "· sale"],
    ["● Live QR ordering for restaurants", "● Live QR ordering for restaurants", "● रेस्टोरेंट के लिए लाइव QR ऑर्डरिंग", "● Restaurants ke liye live QR ordering"],
    ["Open", "Open", "खुला है", "Open"],
    ["Closed", "Closed", "बंद है", "Closed"],
    ["Timing:", "Timing:", "समय:", "Timing:"],
    ["Timing", "Timing", "समय", "Timing"],
    ["Restaurant abhi band hai.", "The restaurant is closed right now.", "रेस्टोरेंट अभी बंद है।", "Restaurant abhi band hai."],
    ["Naya order abhi nahi hoga — thodi der me dobara try karo ya staff se puchho.", "New orders are not being taken right now — try again in a little while or ask the staff.", "अभी नया ऑर्डर नहीं होगा — थोड़ी देर में फिर कोशिश करो या स्टाफ से पूछो।", "Naya order abhi nahi hoga — thodi der me dobara try karo ya staff se puchho."],
    ["Restaurant abhi band hai — naya order nahi hoga.", "The restaurant is closed right now — new orders are not being taken.", "रेस्टोरेंट अभी बंद है — नया ऑर्डर नहीं होगा।", "Restaurant abhi band hai — naya order nahi hoga."],
    ["Restaurant open ho gaya — ab order kar sakte ho", "The restaurant is open again — you can order now", "रेस्टोरेंट खुल गया — अब ऑर्डर कर सकते हो", "Restaurant open ho gaya — ab order kar sakte ho"],
    ["Restaurant abhi band ho gaya hai", "The restaurant has just closed", "रेस्टोरेंट अभी बंद हो गया है", "Restaurant abhi band ho gaya hai"],
    ["Restaurant open / closed", "Restaurant open / closed", "रेस्टोरेंट खुला / बंद", "Restaurant open / closed"],
    ["Band karne par customer QR par band hone ka message dikhega aur naya order nahi hoga. Chal rahi table ka bill, payment aur receipt normal chalega. Staff login bhi chalta rahega.", "When closed, customers scanning the QR see a closed message and cannot place new orders. Bills, payments and receipts for running tables keep working normally, and staff login stays on.", "बंद करने पर ग्राहक को QR पर बंद होने का संदेश दिखेगा और नया ऑर्डर नहीं होगा। चल रही टेबल का बिल, पेमेंट और रसीद सामान्य चलेगा। स्टाफ लॉगिन भी चलता रहेगा।", "Band karne par customer QR par band hone ka message dikhega aur naya order nahi hoga. Chal rahi table ka bill, payment aur receipt normal chalega. Staff login bhi chalta rahega."],
    ["Restaurant open hai", "Restaurant is open", "रेस्टोरेंट खुला है", "Restaurant open hai"],
    ["Restaurant band hai", "Restaurant is closed", "रेस्टोरेंट बंद है", "Restaurant band hai"],
    ["Restaurant band hai.", "Restaurant is closed.", "रेस्टोरेंट बंद है।", "Restaurant band hai."],
    ["Timing note (customer ko dikhega)", "Timing note (shown to customers)", "समय नोट (ग्राहक को दिखेगा)", "Timing note (customer ko dikhega)"],
    ["Khali chhoda to timing nahi dikhegi. Jaise: 11 AM – 11 PM, Sunday band.", "Leave empty to hide the timing. For example: 11 AM – 11 PM, closed on Sunday.", "खाली छोड़ा तो समय नहीं दिखेगा। जैसे: 11 AM – 11 PM, रविवार बंद।", "Khali chhoda to timing nahi dikhegi. Jaise: 11 AM – 11 PM, Sunday band."],
    ["Timing save karo", "Save timing", "समय सेव करो", "Timing save karo"],
    ["Timing note save ho gaya — customer ko band message ke saath dikhega", "Timing note saved — customers will see it with the closed message", "समय नोट सेव हो गया — ग्राहक को बंद संदेश के साथ दिखेगा", "Timing note save ho gaya — customer ko band message ke saath dikhega"],
    ["Restaurant open ho gaya — customer order kar sakte hain", "Restaurant is open — customers can order now", "रेस्टोरेंट खुल गया — ग्राहक ऑर्डर कर सकते हैं", "Restaurant open ho gaya — customer order kar sakte hain"],
    ["Restaurant band kar diya — naya order nahi hoga, bill/payment chalega", "Restaurant closed — no new orders, bills and payments still work", "रेस्टोरेंट बंद कर दिया — नया ऑर्डर नहीं होगा, बिल/पेमेंट चलेगा", "Restaurant band kar diya — naya order nahi hoga, bill/payment chalega"],
    ["Naya order/session nahi hoga — chal rahi tables ka bill/payment normal chalega.", "No new orders or sessions — bills and payments for running tables work normally.", "नया ऑर्डर/सेशन नहीं होगा — चल रही टेबल का बिल/पेमेंट सामान्य चलेगा।", "Naya order/session nahi hoga — chal rahi tables ka bill/payment normal chalega."],
    ["Restaurant open ho gaya — naya order chalega", "Restaurant is open — new orders are on", "रेस्टोरेंट खुल गया — नया ऑर्डर चलेगा", "Restaurant open ho gaya — naya order chalega"],
    ["Restaurant band kar diya gaya hai", "The restaurant has been closed", "रेस्टोरेंट बंद कर दिया गया है", "Restaurant band kar diya gaya hai"],
    ["Staff management", "Staff management", "स्टाफ प्रबंधन", "Staff management"],
    ["Apne restaurant ke waiter, kitchen aur cashier login yahin se banao, hatao ya password reset karo. Admin login sirf owner bana sakta hai.", "Create, remove or password-reset waiter, kitchen and cashier logins for your restaurant here. Only the owner can create an admin login.", "अपने रेस्टोरेंट के वेटर, किचन और कैशियर लॉगिन यहीं से बनाओ, हटाओ या पासवर्ड रीसेट करो। एडमिन लॉगिन सिर्फ मालिक बना सकता है।", "Apne restaurant ke waiter, kitchen aur cashier login yahin se banao, hatao ya password reset karo. Admin login sirf owner bana sakta hai."],
    ["(tum)", "(you)", "(तुम)", "(tum)"],
    ["Password reset", "Reset password", "पासवर्ड रीसेट करो", "Password reset karo"],
    ["Remove", "Remove", "हटाओ", "Remove karo"],
    ["Naya staff login banao", "Create a new staff login", "नया स्टाफ लॉगिन बनाओ", "Naya staff login banao"],
    ["Staff email", "Staff email", "स्टाफ ईमेल", "Staff email"],
    ["Role", "Role", "भूमिका", "Role"],
    ["Password (min 8)", "Password (min 8)", "पासवर्ड (कम से कम 8)", "Password (min 8)"],
    ["Staff login banao", "Create staff login", "स्टाफ लॉगिन बनाओ", "Staff login banao"],
    ["Sahi email daalo — jaise waiter@restaurant.in", "Enter a valid email — like waiter@restaurant.in", "सही ईमेल डालो — जैसे waiter@restaurant.in", "Sahi email daalo — jaise waiter@restaurant.in"],
    ["Password kam se kam 8 characters ka rakho.", "Keep the password at least 8 characters long.", "पासवर्ड कम से कम 8 अक्षर का रखो।", "Password kam se kam 8 characters ka rakho."],
    ["Staff login ban gaya — email aur password staff ko safe tareeke se do", "Staff login created — give the email and password to the staff member safely", "स्टाफ लॉगिन बन गया — ईमेल और पासवर्ड स्टाफ को सुरक्षित तरीके से दो", "Staff login ban gaya — email aur password staff ko safe tareeke se do"],
    ["Staff login hatao", "Remove staff login", "स्टाफ लॉगिन हटाओ", "Staff login hatao"],
    ["Remove karo", "Remove", "हटाओ", "Remove karo"],
    ["Staff login hata diya", "Staff login removed", "स्टाफ लॉगिन हटा दिया", "Staff login hata diya"],
    ["Password reset karo", "Reset password", "पासवर्ड रीसेट करो", "Password reset karo"],
    ["Naya password (min 8)", "New password (min 8)", "नया पासवर्ड (कम से कम 8)", "Naya password (min 8)"],
    ["Password reset ho gaya — staff ko naya password safe tareeke se do", "Password reset done — give the new password to the staff member safely", "पासवर्ड रीसेट हो गया — स्टाफ को नया पासवर्ड सुरक्षित तरीके से दो", "Password reset ho gaya — staff ko naya password safe tareeke se do"],
    ["Subscription renewal due hai.", "Subscription renewal is due.", "सब्सक्रिप्शन रिन्यूअल बाकी है।", "Subscription renewal due hai."],
    ["Renewal date nikal gayi hai", "The renewal date has passed", "रिन्यूअल तारीख निकल गई है", "Renewal date nikal gayi hai"],
    ["Aaj renewal hai", "Renewal is due today", "आज रिन्यूअल है", "Aaj renewal hai"],
    ["Renewal jald hai", "Renewal is coming up soon", "रिन्यूअल जल्द है", "Renewal jald hai"],
    ["Kaam band nahi hoga, sirf yaad dila rahe hain — owner se baat karke renew kar lo.", "Work will not stop — this is only a reminder. Talk to the owner and renew.", "काम बंद नहीं होगा, सिर्फ याद दिला रहे हैं — मालिक से बात करके रिन्यू कर लो।", "Kaam band nahi hoga, sirf yaad dila rahe hain — owner se baat karke renew kar lo."],
    ["Payment method split", "Payment method split", "पेमेंट विधि का बँटवारा", "Payment method split"],
    ["Method", "Method", "विधि", "Method"],
    ["Bills", "Bills", "बिल", "Bills"],
    ["Total check: UPI + Cash + Card + Online = Revenue ✓", "Total check: UPI + Cash + Card + Online = Revenue ✓", "कुल जाँच: UPI + कैश + कार्ड + ऑनलाइन = राजस्व ✓", "Total check: UPI + Cash + Card + Online = Revenue ✓"],
    ["Total check: split revenue se match nahi kar raha — bills dobara check karo.", "Total check: the split does not match revenue — check the bills again.", "कुल जाँच: बँटवारा राजस्व से मेल नहीं खा रहा — बिल दोबारा जाँचो।", "Total check: split revenue se match nahi kar raha — bills dobara check karo."],
    ["You are offline", "You are offline", "आप ऑफ़लाइन हैं", "Tum offline ho"],
    ["Internet connection nahi mil raha. Connection wapas aate hi ye page khud chal padega — order aur bill ka data safe hai.", "No internet connection. As soon as the connection returns this page will work again — order and bill data is safe.", "इंटरनेट कनेक्शन नहीं मिल रहा। कनेक्शन वापस आते ही यह पेज खुद चल पड़ेगा — ऑर्डर और बिल का डेटा सुरक्षित है।", "Internet connection nahi mil raha. Connection wapas aate hi ye page khud chal padega — order aur bill ka data safe hai."],
    ["Internet band hai — connection check karke dobara try karo.", "Internet is off — check your connection and try again.", "इंटरनेट बंद है — कनेक्शन जाँचकर फिर कोशिश करो।", "Internet band hai — connection check karke dobara try karo."],
    ["Try again", "Try again", "फिर कोशिश करो", "Dobara try karo"],
    ["Restaurant disable karo", "Disable restaurant", "रेस्टोरेंट बंद करो", "Restaurant disable karo"],
    ["Restaurant enable karo", "Enable restaurant", "रेस्टोरेंट चालू करो", "Restaurant enable karo"],
    ["Plan status badlo", "Change plan status", "प्लान स्थिति बदलो", "Plan status badlo"],
    ["Plan save karo", "Save plan", "प्लान सेव करो", "Plan save karo"],
    ["ka plan status chuno.", "— choose the plan status.", "का प्लान स्थिति चुनो।", "ka plan status chuno."],
    ["ka monthly subscription. Amount khali chhoda to free/trial rahega.", "— monthly subscription. Leave the amount empty to keep it free/trial.", "का मासिक सब्सक्रिप्शन। राशि खाली छोड़ी तो मुफ़्त/ट्रायल रहेगा।", "ka monthly subscription. Amount khali chhoda to free/trial rahega."],
    ["Monthly amount (₹)", "Monthly amount (₹)", "मासिक राशि (₹)", "Monthly amount (₹)"],
    ["Khali = free/trial", "Empty = free/trial", "खाली = मुफ़्त/ट्रायल", "Khali = free/trial"],
    ["Status", "Status", "स्थिति", "Status"],
    ["Renewal / next due date", "Renewal / next due date", "रिन्यूअल / अगली देय तारीख", "Renewal / next due date"],
    ["Date khali chalegi. Expiry par sirf warning dikhegi, restaurant band nahi hoga.", "The date can be left empty. On expiry only a warning shows — the restaurant is never locked.", "तारीख खाली चलेगी। समाप्ति पर सिर्फ चेतावनी दिखेगी, रेस्टोरेंट बंद नहीं होगा।", "Date khali chalegi. Expiry par sirf warning dikhegi, restaurant band nahi hoga."],
    ["Subscription save karo", "Save subscription", "सब्सक्रिप्शन सेव करो", "Subscription save karo"],
    ["Amount sahi daalo — 0 ya usse zyada, ya khali chhodo free/trial ke liye.", "Enter a valid amount — 0 or more, or leave empty for free/trial.", "राशि सही डालो — 0 या उससे ज़्यादा, या खाली छोड़ो मुफ़्त/ट्रायल के लिए।", "Amount sahi daalo — 0 ya usse zyada, ya khali chhodo free/trial ke liye."],
    ["Renewal date sahi chuno ya khali chhodo.", "Pick a valid renewal date or leave it empty.", "रिन्यूअल तारीख सही चुनो या खाली छोड़ो।", "Renewal date sahi chuno ya khali chhodo."],
    ["ka subscription payment record karo. Status active ho jayega aur renewal ek mahina aage badh jayega.", "— record the subscription payment. Status becomes active and renewal moves one month ahead.", "का सब्सक्रिप्शन पेमेंट दर्ज करो। स्थिति चालू हो जाएगी और रिन्यूअल एक महीना आगे बढ़ जाएगा।", "ka subscription payment record karo. Status active ho jayega aur renewal ek mahina aage badh jayega."],
    ["Payment kaise mila?", "How was the payment received?", "पेमेंट कैसे मिला?", "Payment kaise mila?"],
    ["Paid date", "Paid date", "पेमेंट तारीख", "Paid date"],
    ["Paid date khali chhoda to aaj ki date lagegi.", "Leave the paid date empty to use today's date.", "पेमेंट तारीख खाली छोड़ी तो आज की तारीख लगेगी।", "Paid date khali chhoda to aaj ki date lagegi."],
    ["Agla renewal date (optional)", "Next renewal date (optional)", "अगली रिन्यूअल तारीख (वैकल्पिक)", "Agla renewal date (optional)"],
    ["Khali chhoda to renewal apne aap ek mahina aage set hoga.", "Leave empty and renewal is set one month ahead automatically.", "खाली छोड़ा तो रिन्यूअल अपने आप एक महीना आगे सेट होगा।", "Khali chhoda to renewal apne aap ek mahina aage set hoga."],
    ["Paid mark karo", "Mark paid", "पेड मार्क करो", "Paid mark karo"],
    ["Paid date sahi chuno ya khali chhodo.", "Pick a valid paid date or leave it empty.", "पेमेंट तारीख सही चुनो या खाली छोड़ो।", "Paid date sahi chuno ya khali chhodo."],
    ["ke admin ka naya password set karo. Purana password turant band ho jayega.", "— set a new admin password. The old password stops working at once.", "के एडमिन का नया पासवर्ड सेट करो। पुराना पासवर्ड तुरंत बंद हो जाएगा।", "ke admin ka naya password set karo. Purana password turant band ho jayega."],
    ["Admin email (optional)", "Admin email (optional)", "एडमिन ईमेल (वैकल्पिक)", "Admin email (optional)"],
    ["Khali = pehla admin", "Empty = first admin", "खाली = पहला एडमिन", "Khali = pehla admin"],
    ["Naya password dobara", "New password again", "नया पासवर्ड दोबारा", "Naya password dobara"],
    ["Sahi admin email daalo ya khali chhodo.", "Enter a valid admin email or leave it empty.", "सही एडमिन ईमेल डालो या खाली छोड़ो।", "Sahi admin email daalo ya khali chhodo."],
    ["Dono password match nahi kar rahe — dobara check karo.", "The two passwords do not match — check again.", "दोनों पासवर्ड मेल नहीं खा रहे — दोबारा जाँचो।", "Dono password match nahi kar rahe — dobara check karo."],
    ["ke liye naya staff login banao.", "— create a new staff login.", "के लिए नया स्टाफ लॉगिन बनाओ।", "ke liye naya staff login banao."],
    ["Sahi staff email daalo — jaise waiter@restaurant.in", "Enter a valid staff email — like waiter@restaurant.in", "सही स्टाफ ईमेल डालो — जैसे waiter@restaurant.in", "Sahi staff email daalo — jaise waiter@restaurant.in"],
    ["Restaurant ka naam daalo.", "Enter the restaurant name.", "रेस्टोरेंट का नाम डालो।", "Restaurant ka naam daalo."],
    ["Sahi admin email daalo — jaise owner@restaurant.in", "Enter a valid admin email — like owner@restaurant.in", "सही एडमिन ईमेल डालो — जैसे owner@restaurant.in", "Sahi admin email daalo — jaise owner@restaurant.in"],
    ["Admin password kam se kam 8 characters ka rakho.", "Keep the admin password at least 8 characters long.", "एडमिन पासवर्ड कम से कम 8 अक्षर का रखो।", "Admin password kam se kam 8 characters ka rakho."],
    ["Tables 1 se 200 ke beech rakho.", "Keep tables between 1 and 200.", "टेबल 1 से 200 के बीच रखो।", "Tables 1 se 200 ke beech rakho."],
    ["GST 0 se 28% ke beech rakho.", "Keep GST between 0 and 28%.", "GST 0 से 28% के बीच रखो।", "GST 0 se 28% ke beech rakho."],
    ["Restaurant ban gaya", "Restaurant created", "रेस्टोरेंट बन गया", "Restaurant ban gaya"],
    ["Samajh gaya", "Got it", "समझ गया", "Samajh gaya"],
    ["due date", "due date", "देय तारीख", "due date"],
    ["ban gaya.", "is created.", "बन गया।", "ban gaya."]
  ];

  /* Dynamic strings with interpolated values (table label, amount, PIN…). */
  const PATTERNS = [
    [/^(.+) ka login hata dein\? Wo is email se login nahi kar payega\.$/, (g, l) => ({ en: `Remove the login for ${g[1]}? They will not be able to log in with this email.`, hi: `${g[1]} का लॉगिन हटा दें? वह इस ईमेल से लॉगिन नहीं कर पाएगा।`, hinglish: `${g[1]} ka login hata dein? Wo is email se login nahi kar payega.` })[l]],
    [/^(.+) ke liye naya password set karo\. Purana password turant band ho jayega\.$/, (g, l) => ({ en: `Set a new password for ${g[1]}. The old password stops working at once.`, hi: `${g[1]} के लिए नया पासवर्ड सेट करो। पुराना पासवर्ड तुरंत बंद हो जाएगा।`, hinglish: `${g[1]} ke liye naya password set karo. Purana password turant band ho jayega.` })[l]],
    [/^(.+) ko disable karna hai\? Guest order aur staff login band ho jayega\.$/, (g, l) => ({ en: `Disable ${g[1]}? Guest ordering and staff login will stop.`, hi: `${g[1]} को बंद करना है? गेस्ट ऑर्डर और स्टाफ लॉगिन बंद हो जाएगा।`, hinglish: `${g[1]} ko disable karna hai? Guest order aur staff login band ho jayega.` })[l]],
    [/^(.+) ko enable karna hai\? Guest order aur staff login dobara chalega\.$/, (g, l) => ({ en: `Enable ${g[1]}? Guest ordering and staff login will work again.`, hi: `${g[1]} को चालू करना है? गेस्ट ऑर्डर और स्टाफ लॉगिन दोबारा चलेगा।`, hinglish: `${g[1]} ko enable karna hai? Guest order aur staff login dobara chalega.` })[l]],
    [/^— due date (.+)\.$/, (g, l) => ({ en: `— due date ${g[1]}.`, hi: `— देय तारीख ${g[1]}।`, hinglish: `— due date ${g[1]}.` })[l]],
    [/^New order — Table (.+)$/, (g, l) => ({ en: `New order — Table ${g[1]}`, hi: `नया ऑर्डर — टेबल ${g[1]}`, hinglish: `Naya order — Table ${g[1]}` })[l]],
    [/^Table (.+) ne bill manga — (.+) collect karo 💸$/, (g, l) => ({ en: `Table ${g[1]} asked for the bill — collect ${g[2]} 💸`, hi: `टेबल ${g[1]} ने बिल मांगा — ${g[2]} कलेक्ट करो 💸`, hinglish: `Table ${g[1]} ne bill manga — ${g[2]} collect karo 💸` })[l]],
    [/^Table (.+) par naya phone join maang raha hai — Floor me Allow karo$/, (g, l) => ({ en: `A new phone wants to join Table ${g[1]} — allow it from Floor`, hi: `टेबल ${g[1]} पर नया फोन जुड़ना चाहता है — Floor से Allow करो`, hinglish: `Table ${g[1]} par naya phone join maang raha hai — Floor me Allow karo` })[l]],
    [/^Table (.+) par waiter bulaya hai$/, (g, l) => ({ en: `Waiter called at Table ${g[1]}`, hi: `टेबल ${g[1]} पर वेटर बुलाया है`, hinglish: `Table ${g[1]} par waiter bulaya hai` })[l]],
    [/^Bill paid — (.+)$/, (g, l) => ({ en: `Bill paid — ${g[1]}`, hi: `बिल पे हो गया — ${g[1]}`, hinglish: `Bill paid — ${g[1]}` })[l]],
    [/^Table (.+) payment auto-confirm ✓ (.+) \(bank SMS se\)$/, (g, l) => ({ en: `Table ${g[1]} payment auto-confirmed ✓ ${g[2]} (via bank SMS)`, hi: `टेबल ${g[1]} का पेमेंट अपने आप कन्फर्म ✓ ${g[2]} (बैंक SMS से)`, hinglish: `Table ${g[1]} payment auto-confirm ✓ ${g[2]} (bank SMS se)` })[l]],
    [/^UPI payment confirm ho gaya — (.+)$/, (g, l) => ({ en: `UPI payment confirmed — ${g[1]}`, hi: `UPI पेमेंट कन्फर्म हो गया — ${g[1]}`, hinglish: `UPI payment confirm ho gaya — ${g[1]}` })[l]],
    [/^Table (.+) ka bill ready — customer ko payment options dikh rahe hain$/, (g, l) => ({ en: `Table ${g[1]} bill is ready — customer can see payment options`, hi: `टेबल ${g[1]} का बिल तैयार है — कस्टमर को पेमेंट ऑप्शन दिख रहे हैं`, hinglish: `Table ${g[1]} ka bill ready — customer ko payment options dikh rahe hain` })[l]],
    [/^Table (.+) open — PIN (\d+) guest ko bata do$/, (g, l) => ({ en: `Table ${g[1]} open — tell the guest PIN ${g[2]}`, hi: `टेबल ${g[1]} खुल गई — गेस्ट को PIN ${g[2]} बता दो`, hinglish: `Table ${g[1]} open — PIN ${g[2]} guest ko bata do` })[l]],
    [/^Naya PIN (\d+) — purana band ho gaya$/, (g, l) => ({ en: `New PIN ${g[1]} — the old one is off`, hi: `नया PIN ${g[1]} — पुराना बंद हो गया`, hinglish: `Naya PIN ${g[1]} — purana band ho gaya` })[l]],
    [/^Table (.+) ka session band karein\? Saare unpaid order cancel ho jayenge aur table free ho jayegi\.$/, (g, l) => ({ en: `Close Table ${g[1]}'s session? All unpaid orders will be cancelled and the table will become free.`, hi: `टेबल ${g[1]} का सेशन बंद करें? सारे बिना पेमेंट वाले ऑर्डर कैंसिल हो जाएंगे और टेबल फ्री हो जाएगी।`, hinglish: `Table ${g[1]} ka session band karein? Saare unpaid order cancel ho jayenge aur table free ho jayegi.` })[l]],
    [/^Table (.+) free ho gayi$/, (g, l) => ({ en: `Table ${g[1]} is free now`, hi: `टेबल ${g[1]} फ्री हो गई`, hinglish: `Table ${g[1]} free ho gayi` })[l]],
    [/^Bill generated for Table (.+)$/, (g, l) => ({ en: `Bill generated for Table ${g[1]}`, hi: `टेबल ${g[1]} का बिल बन गया`, hinglish: `Table ${g[1]} ka bill ban gaya` })[l]],
    [/^(UPI|CASH|CARD) payment recorded — Table (.+)$/, (g, l) => ({ en: `${g[1]} payment recorded — Table ${g[2]}`, hi: `${g[1]} पेमेंट दर्ज हो गया — टेबल ${g[2]}`, hinglish: `${g[1]} payment record ho gaya — Table ${g[2]}` })[l]],
    [/^Table (.+) ka QR change karein\? Purana printed QR turant band ho jayega, naya print karke chipkana padega\.$/, (g, l) => ({ en: `Change Table ${g[1]}'s QR? The old printed QR will stop working at once; print and stick the new one.`, hi: `टेबल ${g[1]} का QR बदलें? पुराना छपा QR तुरंत बंद हो जाएगा, नया प्रिंट करके चिपकाना पड़ेगा।`, hinglish: `Table ${g[1]} ka QR change karein? Purana printed QR turant band ho jayega, naya print karke chipkana padega.` })[l]],
    [/^Table (.+) ka naya QR ban gaya — Print QR dabake naya wala chipka do$/, (g, l) => ({ en: `New QR ready for Table ${g[1]} — tap Print QR and stick the new one`, hi: `टेबल ${g[1]} का नया QR बन गया — Print QR दबाकर नया वाला चिपका दो`, hinglish: `Table ${g[1]} ka naya QR ban gaya — Print QR dabake naya wala chipka do` })[l]],
    [/^(.+) ko (disable|enable) karna hai\?( Guest order aur staff login band ho jayega\.)?$/, (g, l) => ({
      en: `${g[2] === 'disable' ? 'Disable' : 'Enable'} ${g[1]}?${g[3] ? ' Guest ordering and staff login will stop.' : ''}`,
      hi: `${g[1]} को ${g[2] === 'disable' ? 'बंद' : 'चालू'} करना है?${g[3] ? ' गेस्ट ऑर्डर और स्टाफ लॉगिन बंद हो जाएगा।' : ''}`,
      hinglish: `${g[1]} ko ${g[2]} karna hai?${g[3] || ''}`,
    })[l]],
    [/^(.+) (disabled|enabled) ho gaya$/, (g, l) => ({ en: `${g[1]} is now ${g[2]}`, hi: `${g[1]} ${g[2] === 'disabled' ? 'बंद' : 'चालू'} हो गया`, hinglish: `${g[1]} ${g[2]} ho gaya` })[l]],
    [/^Paid mark ho gaya — agla renewal (.+)$/, (g, l) => ({ en: `Marked paid — next renewal ${g[1]}`, hi: `पेड मार्क हो गया — अगला रिन्यूअल ${g[1]}`, hinglish: `Paid mark ho gaya — agla renewal ${g[1]}` })[l]],
    [/^Password reset ho gaya — (.+) ko naya password safe tareeke se do$/, (g, l) => ({ en: `Password reset done — give the new password to ${g[1]} safely`, hi: `पासवर्ड रीसेट हो गया — ${g[1]} को नया पासवर्ड सुरक्षित तरीके से दो`, hinglish: `Password reset ho gaya — ${g[1]} ko naya password safe tareeke se do` })[l]],
    [/^(.+) ke admin ka naya password \(min 8 characters\):$/, (g, l) => ({ en: `New admin password for ${g[1]} (min 8 characters):`, hi: `${g[1]} के एडमिन का नया पासवर्ड (कम से कम 8 अक्षर):`, hinglish: `${g[1]} ke admin ka naya password (min 8 characters):` })[l]],
    [/^Add one (.+)$/, (g, l) => ({ en: `Add one ${g[1]}`, hi: `एक और ${g[1]} जोड़ो`, hinglish: `Ek aur ${g[1]} add karo` })[l]],
    [/^Remove one (.+)$/, (g, l) => ({ en: `Remove one ${g[1]}`, hi: `एक ${g[1]} हटाओ`, hinglish: `Ek ${g[1]} hatao` })[l]],
    [/^Price for (.+)$/, (g, l) => ({ en: `Price for ${g[1]}`, hi: `${g[1]} की कीमत`, hinglish: `${g[1]} ka price` })[l]],
    [/^(\d+) orders$/, (g, l) => ({ en: `${g[1]} orders`, hi: `${g[1]} ऑर्डर`, hinglish: `${g[1]} orders` })[l]],
    [/^(\d+) dishes on menu$/, (g, l) => ({ en: `${g[1]} dishes on menu`, hi: `मेनू में ${g[1]} डिश`, hinglish: `Menu me ${g[1]} dishes` })[l]],
    [/^(\d+) tables ready$/, (g, l) => ({ en: `${g[1]} tables ready`, hi: `${g[1]} टेबल तैयार`, hinglish: `${g[1]} tables ready` })[l]],
    [/^(\d+) staff roles$/, (g, l) => ({ en: `${g[1]} staff roles`, hi: `${g[1]} स्टाफ रोल`, hinglish: `${g[1]} staff roles` })[l]],
    [/^(\d+) min$/, (g, l) => ({ en: `${g[1]} min`, hi: `${g[1]} मिनट`, hinglish: `${g[1]} min` })[l]],
    [/^(\d+) h (\d+) min$/, (g, l) => ({ en: `${g[1]} h ${g[2]} min`, hi: `${g[1]} घंटा ${g[2]} मिनट`, hinglish: `${g[1]} h ${g[2]} min` })[l]],
    [/^Request failed \((\d+)\)$/, (g, l) => ({ en: `Request failed (${g[1]})`, hi: `रिक्वेस्ट फेल हो गई (${g[1]})`, hinglish: `Request fail ho gayi (${g[1]})` })[l]],
    [/^Cancel hue order \((\d+)\)$/, (g, l) => ({ en: `Cancelled orders (${g[1]})`, hi: `कैंसिल हुए ऑर्डर (${g[1]})`, hinglish: `Cancel hue order (${g[1]})` })[l]],
    [/^(.+) ago · (.+)$/, (g, l) => ({ en: `${g[1]} ago · ${g[2]}`, hi: `${translate(g[1], l)} पहले · ${g[2]}`, hinglish: `${g[1]} pehle · ${g[2]}` })[l]],
    [/^(.+) ago$/, (g, l) => ({ en: `${g[1]} ago`, hi: `${translate(g[1], l)} पहले`, hinglish: `${translate(g[1], l)} pehle` })[l]],
    [/^Seated (.+) ago$/, (g, l) => ({ en: `Seated ${g[1]} ago`, hi: `${translate(g[1], l)} पहले बैठे`, hinglish: `${translate(g[1], l)} pehle baithe` })[l]],
    [/^Cashier ko Table (.+) bolo — (.+) cash de do, receipt yahin aa jayegi\.$/, (g, l) => ({ en: `Tell the cashier Table ${g[1]} and pay ${g[2]} in cash — the receipt will appear here.`, hi: `कैशियर को टेबल ${g[1]} बोलकर ${g[2]} कैश दे दो — रसीद यहीं आ जाएगी।`, hinglish: `Cashier ko Table ${g[1]} bolo — ${g[2]} cash de do, receipt yahin aa jayegi.` })[l]],
    [/^Cashier ko Table (.+) bolo — card machine se (.+) pay karo, receipt yahin aa jayegi\.$/, (g, l) => ({ en: `Tell the cashier Table ${g[1]} and pay ${g[2]} on the card machine — the receipt will appear here.`, hi: `कैशियर को टेबल ${g[1]} बोलकर कार्ड मशीन से ${g[2]} पे करो — रसीद यहीं आ जाएगी।`, hinglish: `Cashier ko Table ${g[1]} bolo — card machine se ${g[2]} pay karo, receipt yahin aa jayegi.` })[l]],
    [/^Table (.+) · Scan karke order$/, (g, l) => ({ en: `Table ${g[1]} · Scan to order`, hi: `टेबल ${g[1]} · स्कैन करके ऑर्डर करो`, hinglish: `Table ${g[1]} · Scan karke order` })[l]],
    [/^Waiting for (waiter|kitchen|cashier|admin)$/, (g, l) => ({ en: `Waiting for ${g[1]}`, hi: `${translate(g[1], l)} का इंतज़ार है`, hinglish: `${g[1]} ka wait ho raha hai` })[l]],
    [/^(\d+) items?$/, (g, l) => ({ en: `${g[1]} item${g[1] === '1' ? '' : 's'}`, hi: `${g[1]} आइटम`, hinglish: `${g[1]} item` })[l]],
    [/^(\d+) in bag$/, (g, l) => ({ en: `${g[1]} in bag`, hi: `बैग में ${g[1]}`, hinglish: `Bag me ${g[1]}` })[l]],
    [/^CGST \((.+)\)$/, (g, l) => `CGST (${g[1]})`],
    [/^SGST \((.+)\)$/, (g, l) => `SGST (${g[1]})`],
    [/^Table (.+)$/, (g, l) => ({ en: `Table ${g[1]}`, hi: `टेबल ${g[1]}`, hinglish: `Table ${g[1]}` })[l]],
    [/^(.+) — Table (.+)$/, (g, l) => ({ en: `${g[1]} — Table ${g[2]}`, hi: `${g[1]} — टेबल ${g[2]}`, hinglish: `${g[1]} — Table ${g[2]}` })[l]],
  ];

  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  const bySource = new Map();
  for (const row of DICT) bySource.set(norm(row[0]), row);
  const langIndex = { en: 1, hi: 2, hinglish: 3 };
  // Longest phrases first for substring fallback.
  const phrases = [...DICT]
    .filter((r) => norm(r[0]).length >= 4)
    .sort((a, b) => norm(b[0]).length - norm(a[0]).length);

  function translate(raw, lang) {
    const text = String(raw ?? '');
    const core = norm(text);
    if (!core || !/[A-Za-z\u0900-\u097F]/.test(core)) return text;
    const lead = text.match(/^\s*/)[0];
    const trail = text.match(/\s*$/)[0];
    const exact = bySource.get(core);
    if (exact) return lead + exact[langIndex[lang]] + trail;
    for (const [re, fn] of PATTERNS) {
      const m = core.match(re);
      if (m) return lead + fn(m, lang) + trail;
    }
    // Phrase fallback: replace known UI phrases inside a longer string.
    let out = core;
    let changed = false;
    for (const row of phrases) {
      const src = norm(row[0]);
      if (src.length < 4 || !out.includes(src)) continue;
      const rep = row[langIndex[lang]];
      if (rep === src) continue;
      out = out.split(src).join(rep);
      changed = true;
    }
    return changed ? lead + out + trail : text;
  }

  /* ---------- browser layer ---------- */
  let lang = 'en';
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (LANGS.includes(saved)) lang = saved;
  } catch { /* private mode — default English */ }

  const SKIP_SELECTOR = [
    'script', 'style', 'textarea', '[data-i18n-skip]', '.tt-lang-switch',
    '#restaurant-name', '.g-restaurant', '.g-card-name', '.g-bag-name',
    '.g-pair-name', '.g-sheet-name', '.g-card-desc', '.g-sheet-desc',
    '.rname', '.ttr-r-name', '.brand', '.o-brand', '.g-foot-brand',
  ].join(',');

  const originalText = new WeakMap();
  const appliedText = new WeakMap();
  const originalAttr = new WeakMap();
  const ATTRS = ['placeholder', 'title', 'aria-label'];

  function isSkipped(node) {
    const el = node.nodeType === 1 ? node : node.parentElement;
    return !el || Boolean(el.closest(SKIP_SELECTOR));
  }

  function translateTextNode(node) {
    if (isSkipped(node)) return;
    const current = node.nodeValue;
    if (appliedText.get(node) !== current) originalText.set(node, current);
    const original = originalText.get(node) ?? current;
    const next = translate(original, lang);
    appliedText.set(node, next);
    if (next !== current) node.nodeValue = next;
  }

  function translateAttrs(el) {
    if (isSkipped(el)) return;
    let store = originalAttr.get(el);
    if (!store) { store = {}; originalAttr.set(el, store); }
    for (const attr of ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      const current = el.getAttribute(attr);
      if (store[attr + ':applied'] !== current) store[attr] = current;
      const next = translate(store[attr] ?? current, lang);
      store[attr + ':applied'] = next;
      if (next !== current) el.setAttribute(attr, next);
    }
  }

  function translateTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { translateTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(translateTextNode);
    if (root.nodeType === 1) translateAttrs(root);
    root.querySelectorAll?.('[placeholder],[title],[aria-label]').forEach(translateAttrs);
  }

  function buildSwitcher() {
    const nav = document.createElement('nav');
    nav.className = 'tt-lang-switch';
    nav.setAttribute('aria-label', 'Language / भाषा');
    nav.setAttribute('data-i18n-skip', '');
    for (const code of LANGS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.lang = code;
      btn.textContent = LANG_LABEL[code];
      btn.className = 'tt-lang-btn' + (code === lang ? ' active' : '');
      btn.setAttribute('aria-pressed', code === lang ? 'true' : 'false');
      btn.addEventListener('click', () => setLang(code));
      nav.appendChild(btn);
    }
    return nav;
  }

  function injectStyle() {
    const style = document.createElement('style');
    style.textContent = `
      .tt-lang-switch{display:inline-flex;gap:2px;background:#fff;border:1px solid #eadfce;
        border-radius:999px;padding:3px;box-shadow:0 2px 10px rgba(43,22,8,.08);flex:none}
      .tt-lang-btn{border:0;background:transparent;color:#6b5a48;font:700 12.5px/1 inherit;
        padding:10px 13px;border-radius:999px;cursor:pointer;min-height:44px;min-width:44px;
        touch-action:manipulation}
      .tt-lang-btn.active{background:#141210;color:#fff}
      .tt-lang-btn:focus-visible{outline:3px solid rgba(20,18,16,.35);outline-offset:2px}
      .tt-lang-row{display:flex;justify-content:flex-end;padding:2px 0 10px;max-width:520px;margin:0 auto}
      @media (max-width:420px){.tt-lang-btn{padding:10px 11px}}`;
    document.head.appendChild(style);
  }

  function placeSwitcher() {
    if (document.querySelector('.tt-lang-switch')) return;
    const nav = buildSwitcher();
    const staffBar = document.querySelector('.topbar-inner');
    const ownerBar = document.querySelector('.o-top');
    const landingBar = document.querySelector('header.topbar .topbar-inner, header .nav, header nav');
    if (staffBar) { staffBar.insertBefore(nav, staffBar.querySelector('#conn')); return; }
    if (ownerBar) { ownerBar.insertBefore(nav, ownerBar.querySelector('.o-spacer')?.nextSibling || null); return; }
    const guestMain = document.querySelector('main.g-app');
    if (guestMain) {
      const row = document.createElement('div');
      row.className = 'tt-lang-row';
      row.appendChild(nav);
      guestMain.insertBefore(row, guestMain.firstChild);
      return;
    }
    if (landingBar) { landingBar.appendChild(nav); return; }
    nav.style.cssText = 'position:fixed;top:10px;right:10px;z-index:9999';
    document.body.appendChild(nav);
  }

  function refreshSwitcher() {
    document.querySelectorAll('.tt-lang-btn').forEach((btn) => {
      const active = btn.dataset.lang === lang;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function setLang(next) {
    if (!LANGS.includes(next)) return;
    lang = next;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
    refreshSwitcher();
    translateTree(document.documentElement);
  }

  function init() {
    injectStyle();
    document.documentElement.lang = lang === 'hi' ? 'hi' : 'en';
    placeSwitcher();
    translateTree(document.documentElement);
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData') translateTextNode(m.target);
        else if (m.type === 'attributes') translateAttrs(m.target);
        else m.addedNodes.forEach((n) => translateTree(n));
      }
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS,
    });
    // Native dialogs carry UI text too.
    const origAlert = window.alert.bind(window);
    const origConfirm = window.confirm.bind(window);
    const origPrompt = window.prompt.bind(window);
    window.alert = (msg) => origAlert(translate(msg, lang));
    window.confirm = (msg) => origConfirm(translate(msg, lang));
    window.prompt = (msg, def) => origPrompt(translate(msg, lang), def);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }

  return {
    LANGS, DICT, PATTERNS, translate,
    getLang: () => lang,
    setLang,
    t: (s) => translate(s, lang),
  };
})();

if (typeof window !== 'undefined') window.TableTurnI18n = TableTurnI18n;
if (typeof module !== 'undefined' && module.exports) module.exports = TableTurnI18n;
