# TableTurn — Restaurant Setup Guide

**QR scan karo, order karo, bill banao. Bas itna simple.**

Ye guide restaurant owner aur staff ke liye hai. Step-by-step follow karo, 30 minute me setup ho jayega.
Language simple rakhi hai — jahan English word aaye, wo screen par dikhne wala word hai.

> **Live site:** https://tableturn.karanrajbhar.in
> **Restaurant Login (Malik / Staff):** https://tableturn.karanrajbhar.in/staff — malik (admin), waiter, kitchen, cashier sabka login yahi hai
> **Customer Demo:** https://tableturn.karanrajbhar.in/demo
> **Owner dashboard:** https://tableturn.karanrajbhar.in/owner (sirf Karan ke liye)
> **Support:** Karan — [Karan ka number yahan likhein]

---

## 1. TableTurn kya hai?

TableTurn ek QR table-ordering system hai:

1. Customer table par lage **QR code ko scan** karta hai.
2. Uske phone par **menu khul jata hai** — photo, price, veg/non-veg sab dikhta hai.
3. Customer order karta hai. Order seedha **kitchen screen** par aata hai.
4. Kitchen khana banata hai, waiter table par deta hai.
5. End me **bill banta hai, customer counter par pay karta hai.**

Customer ko koi app download nahi karna. Sirf camera se QR scan karna hai.

**Fayde:**
- Waiter ko har table par order lene nahi jana padta — galti kam hoti hai.
- Kitchen ko order turant milta hai, kagaz ki parchi nahi.
- Bill automatic banta hai, GST ke saath.
- Din ke end me **Day Summary** — kitni sale hui, sab ek jagah.

> [Screenshot: Customer ke phone par menu screen]

### Kya-kya chahiye?

| Cheez | Kyun chahiye | Zaroori hai? |
|---|---|---|
| Ek phone ya tablet (kitchen/counter ke liye) | Order dekhne ke liye | Haan, zaroori |
| Internet (Wi-Fi ya mobile data) | System online chalta hai | Haan, zaroori |
| Printer (normal) | Table QR print karne ke liye (ek baar) | Haan, ek baar |
| QR stand / lamination | QR table par lagane ke liye | Salah hai, zaroori nahi |
| Thermal printer 58mm ya 80mm | Bill ki parchi print karne ke liye | Optional — bina iske bhi bill phone par dikhta hai |
| Customer ka phone | QR scan + order | Customer ka apna hota hai |

**Note:** Thermal printer nahi hai to bhi kaam chalega. Bill screen par dikhega, customer counter par pay karega. Printer baad me bhi lag sakta hai.

---

## 2. Restaurant banana (ye kaam Karan karega)

Restaurant ka account **Owner Dashboard** se banta hai. Ye sirf Karan ke paas hai — restaurant ko iska login nahi milta.

Karan ye steps karega:

1. https://tableturn.karanrajbhar.in/owner par login karo.
2. **Create Restaurant / Naya Restaurant** par click karo.
3. Ye details bharo:
   - **Restaurant ka naam** (jaise bill par dikhna chahiye)
   - **GST rate** — restaurant par jo rate lagu hai wahi dalo (system CGST + SGST me aadha-aadha baant dega). Galat rate mat dalo — bill par wahi chapega.
   - **Tables ki sankhya** — jitni table hain (baad me badha bhi sakte ho)
   - **Admin login** — restaurant ke liye ek username/email + strong password banao.
4. **Plan status** set karo — abhi sab **trial/free** hai, subscription amount set mat karo jab tak Karan pricing na bole. Subscription owner dashboard se hi set hota hai (8.5 dekho).
5. Save karo. Restaurant taiyaar hai.

> [Screenshot: Owner dashboard — naya restaurant banana]

### Restaurant ko login dena — safe tareeka

1. Admin login (username + password) restaurant owner ko **aamne-saamne ya call par** batao. WhatsApp par password bhejna avoid karo; bhejna pade to baad me delete karwao.
2. Owner ko bolo: **pehle din hi password badal le** (agar option mile) ya Karan se badalwa le.
3. Har staff ko alag role do (Section 6 dekho) — sabko admin mat banao.
4. **Demo password kabhi real restaurant ko mat do.** Demo alag hai, real restaurant ka password alag aur strong hona chahiye.
5. Password kagaz par likh kar counter par mat chipkao.

---

## 3. Restaurant Login kaha hai? (Malik + Staff)

Home page par 3 bade card hain — **Customer Demo**, **Restaurant Login (Malik / Staff)** aur **Owner Dashboard**. Galat jagah mat jao:

1. Phone/tablet ke browser me kholo: **https://tableturn.karanrajbhar.in** → **Restaurant Login (Malik / Staff)** card dabao. (Seedha link: **https://tableturn.karanrajbhar.in/staff**)
2. Apna email aur password dalo. **Malik (admin), waiter, kitchen, cashier — sabka login yahi ek hai.**
3. Login ke baad role ke hisaab se screen khulegi: malik ko **Malik Dashboard**, waiter ko Floor, kitchen ko Kitchen board.
4. **Staff app (APK)** mila hai to wo bhi use kar sakte ho — login wahi rahega jo Karan ne diya hai.

> [Screenshot: detail-restaurant-login.png — Restaurant Login screen]

### 3.1 Malik Dashboard — sab kuchh ek jagah

Malik (admin) login karte hi **Malik Dashboard** khulta hai:
- Upar **Malik Overview**: aaj ki sale/orders, is mahine ki sale, occupied tables, payment claims, pichhle 7 din ki sale, top items.
- **Setup checklist** banner: jo baki hai wahi dikhega — 1) UPI ID dalo, 2) Menu check karo, 3) Tables QR print karo. Har line par tap karne se seedha wahi section khulega.
- Neeche **section chips**: 💳 Payment / UPI QR · 🍽️ Menu · ▦ Tables & QR · 👥 Staff · 📩 SMS Auto · ⭐ Subscription · 🏪 Restaurant — koi bhi setting 2 tap me.

> [Screenshot: detail-malik-overview.png — Malik Dashboard overview + setup checklist]

### 3.2 UPI QR setting kaha hai? (sabse zaroori)

1. **Restaurant Login** karo malik (admin) email se.
2. **Malik Dashboard** me sabse pehla card hai: **💳 Payment / UPI QR Settings**. (Ya upar chip **💳 Payment / UPI QR** dabao.)
3. **Apni UPI ID** dalo (PhonePe/GPay/Paytm me jo dikhti hai, jaise `naam@okhdfcbank`).
4. **UPI QR ON** karo, Cash/Card jo chahiye wo ON rakho.
5. **Payment / UPI QR save karo** dabao. Bas — ab customer ko bill par exact amount wala UPI QR dikhega, paisa seedha tumhari UPI par aayega.
6. Pehle ₹1 ka test payment karke confirm kar lo.

> [Screenshot: detail-admin-payment-upi.png — Payment / UPI QR Settings card]

**Note:** Customer ke phone par bill **print** karne ka option nahi aata — customer receipt dekhta hai, **Download receipt** se save kar sakta hai, aur **Tear receipt** animation chalta hai sound ke saath. Print sirf staff side hai (thermal printer).

**Salah:** Kitchen wale tablet ko hamesha login rakho aur charger par lagakar rakho, taaki order miss na ho. Screen band na ho, iske liye tablet settings me screen timeout badha do.

---

## 4. Menu setup (sabse important step)

Menu achha hoga to order zyada aayega. Admin login se ye karo:

### 4.1 Category banao
1. **Menu** section me jao.
2. **Add Category** — jaise: Starters, Main Course, Breads, Chinese, Drinks, Desserts.
3. Category ka order waisa rakho jaisa customer pehle dekhe (popular cheez upar).

### 4.2 Item add karo
Har item ke liye:
1. **Naam** — saaf naam likho (jaise "Paneer Butter Masala", sirf "Paneer" nahi).
2. **Price** — sahi price dalo, bill isi se banega.
3. **Veg / Non-veg** — sahi tick karo. Customer veg dot dekh kar order karta hai, galti hui to complaint pakki.
4. **Category** chuno.
5. **Photo** lagao (neeche dekho).
6. **Availability ON** rakho. Jo item aaj nahi ban raha, use OFF kar do — customer ko dikhega nahi, galat order nahi aayega.
7. Save karo.

> [Screenshot: Menu me item add karna]

### 4.3 Photo lagana
Do tareeke hain:
- **Upload:** phone se photo select karke upload karo.
- **URL:** photo ka link paste karo (sirf apni photo ka link use karo).

**Achhi photo ke tips:**
- Din ki roshni me, upar se (top angle) photo lo.
- Plate saaf ho, background simple ho.
- Photo blur na ho — customer photo dekh kar hi order karta hai.
- Har item ki apni photo ho to best. Photo nahi hai to bhi item chalega, lekin photo wala item zyada bikta hai.
- **Apni asli dish ki HD photo daalo** — upload apne aap HD quality (1600px tak) rakhta hai, photo chhoti/blur nahi hogi. Demo menu ki photos sirf demo ke liye hain (free-license wali); asli restaurant apni dish ki photo lagaye, internet se uthai photo mat lagao.

### 4.4 Roz ka menu badalna
- Item khatam ho gaya? **Availability OFF** kar do, delete mat karo.
- Price badla? Item edit karke naya price save karo — customer ko turant naya price dikhega.
- Naya item aaya? Upar wale steps se add kar do.

---

## 5. Tables aur QR code

Har table ka **apna alag QR** hota hai. Customer jis table ka QR scan karega, order usi table par aayega.

### 5.1 QR print karna
1. Admin login me **Tables** section me jao.
2. **Print QR** option chuno — ek A4 page par **4 QR** aate hain.
3. Print karo. Achha hoga agar:
   - Motte kagaz (thick paper) par print karo, ya
   - Lamination karwa lo — paani/chai girne se kharab nahi hoga, ya
   - QR stand me lagao.
4. Har QR par **table number** saaf dikhna chahiye — print ke baad check karo ki QR aur table number match hai.

> [Screenshot: Tables page aur QR print sheet]

### 5.2 Table par lagana
1. QR ko table ke beech me ya kone par aisi jagah lagao jahan customer aasani se scan kar sake.
2. QR ke neeche chhota sa likh sakte ho: *"Scan karke order karein"*.
3. **Test scan zaroor karo:** apne phone se har table ka QR scan karke dekho — sahi table number aur menu khulna chahiye.

### 5.3 Change QR kab karein?
QR **permanent** hota hai — roz badalne ki zaroorat nahi.

**Change QR tab karo jab:**
- Kisi ne table ke QR ki photo le li ho aur bahar se fake order aa rahe hon.
- QR ki photo social media par chali gayi ho.

Change QR karne se purana QR band ho jata hai aur naya QR banta hai — **naya QR print karke table par lagana padega.** Isliye bina wajah Change QR mat karo.

**Dhyaan do:** Table QR ki photo kabhi social media / WhatsApp status par mat dalo. Bahar wala aadmi us photo se fake order bhej sakta hai.

---

## 6. Staff roles — kisko kya kaam

| Role | Kaun | Kya kar sakta hai |
|---|---|---|
| **Admin** | Owner / manager | Sab kuch — menu, tables, bill, settings, day summary |
| **Waiter** | Table serve karne wala | Order dekhna, table sambhalna, customer ki madad |
| **Kitchen** | Cook / kitchen staff | Kitchen screen — order accept, preparing, ready |
| **Cashier** | Counter wala | Bill banana, payment lena, receipt print |

**Rule:** Jisko jitna kaam, utna hi access. Kitchen ko admin login mat do. Password kisi bahar wale ko mat batao.

### Kitchen screen training
Kitchen tablet par order aate hi ye steps hain:

1. **Accept** — order mila, banana shuru karne wale ho.
2. **Preparing** — khana ban raha hai.
3. **Ready** — khana taiyaar hai, waiter le jaye.
4. **Served** — table par pahunch gaya.

Har step par button dabao — customer ko apne phone par status dikhta hai ("Preparing", "Ready"), isliye customer baar-baar nahi poochta.

> [Screenshot: Kitchen screen — order cards]

### Verify + Accept (pehla order)
Table ka **pehla order** staff ko verify karke accept karna padta hai.

**Kyun?** Taaki koi bahar se ya mazak me fake order na bhej sake. Staff pehle dekhe ki table par sach me customer baitha hai, phir **Verify + Accept** kare. Uske baad us table ke order normal aate hain.

**Staff ko samjhao:** Naya order aaye to pehle table ki taraf dekho — customer hai to accept karo, table khaali hai to accept mat karo (Section 10 me fake order wala fix dekho).

---

## 7. Customer kaise order karega (staff ko samjhana hai)

Staff ko customer flow pata hoga to wo customer ki madad kar payega:

> **Language (bhasha) option:** Har screen ke upar **EN | हिं | Hinglish** button hai. Default **English** rehta hai. Customer/staff apni pasand ki bhasha chune — Hindi (देवनागरी) ya Hinglish (Roman Hindi). Pasand usi phone me save ho jati hai, agli baar wahi bhasha khulegi. Menu item ke naam nahi badalte, sirf button/message ki bhasha badalti hai.

1. Customer table ka **QR scan** karta hai (phone camera se).
2. Menu khulta hai — category chuno, item dekho, **Add** karo.
3. **Bag/Cart** me jaakar order confirm karta hai.
4. Pehle order par staff **Verify + Accept** karta hai (Section 6).
5. Customer ko phone par order status dikhta hai.
6. Aur kuch chahiye to wahi se dobara order kar sakta hai.
7. Khana ho jaye aur sab serve ho jaye to customer ke phone par **"Bill maango / Pay karo 💸"** button aata hai — dabate hi bill + payment methods (UPI QR / Cash / Card) aa jate hain. Staff ko bhi message milta hai ki table ne bill manga.
8. **Call Waiter** button se waiter ko bula sakta hai.

> [Screenshot: Customer order flow — menu, bag, status]

### Dubara order — table block nahi hoti, staff confirm karta hai (29 Dec 2026)
Ye TableTurn ka session algorithm hai. **Table kabhi completely block nahi hoti.**

1. **Pehla order normal hota hai.** Jo phone pehle order karta hai wo table ka **primary** phone ban jata hai. Pehle order par staff Verify + Accept karta hai.
2. **Wahi phone dobara order kare** to bina kisi rukawat ke order ho jata hai.
3. **Dusra phone** (table par baitha dost, ya galti se scan karne wala) order kare to:
   - Customer ke phone par **waiting screen** aati hai: *"Table par pehle se order chal raha hai, staff se confirm karwaya ja raha hai…"*
   - Staff ke Floor screen par upar **lal card** aata hai: *"Table T1 se naya order — wahi customer hai?"* saath me sound, toast aur tab par badge.
   - Staff table ki taraf dekh kar **Allow** kare to order usi table ke session me jud jata hai aur kitchen me chala jata hai. Dusra phone bhi ab primary ki tarah order kar sakta hai.
   - **Reject** kare to order banta hi nahi, customer ko polite message milta hai. Reject ke baad wo phone 2 minute tak dobara request nahi bhej sakta.
   - 2 minute tak jawab na mile to customer **"Staff ko yaad dilao"** button se reminder bhej sakta hai. 10 minute me jawab na aaye to request expire ho jati hai, customer dobara bhej sakta hai.
   - Ek table par ek samay me **ek hi** pending request rehti hai.
4. **Bill ban chuka ho** aur naya order aaye to staff confirm karega, lekin order **purana bill clear hone tak hold** rahega. Bill pay hote hi order naye session me apne aap chal jayega — customer ko waiting screen par ye saaf dikhta hai.
5. Har request, Allow aur Reject **audit log** me record hota hai (malik dekh sakta hai kisne kya kiya).

**Malik mode chun sakta hai** (Admin → Dubara order confirmation):
- **Staff confirmation (default, recommended)** — upar wala tareeka.
- **Strict block** — purana tareeka, dusra phone order hi nahi kar sakta.
- **Open** — koi bhi phone seedha order kar sakta hai (bill pending par bhi hold rahega).

### Table PIN mode (optional — default OFF)
PIN mode ON karne par customer ko order se pehle table ka **PIN** dalna padta hai. PIN staff batata hai. Sahi PIN dalne wala phone seedha jud jata hai — confirmation ka wait nahi.

- **Default OFF hai** — normal restaurant ke liye OFF hi rakho, customer ke liye easy hai.
- **ON kab karein?** Jab fake order zyada aa rahe hon, ya badi jagah ho jahan staff har table par nazar nahi rakh sakta.
- PIN mode admin settings se ON/OFF hota hai. ON karo to staff ko PIN batana yaad rakho, warna customer atke ga.

### Spam limit
System me spam limit hai — koi baar-baar jaldi-jaldi order bhej kar pareshan nahi kar sakta. Aisa ho to system khud rok deta hai. Staff ko kuch karne ki zaroorat nahi.

---

## 8. Billing aur payment

### 8.1 Bill banana aur payment lena
Bill teen tareeke se ban sakta hai — jo pehle ho jaye:
1. **Customer khud:** sab serve hone ke baad customer ke phone par **"Bill maango / Pay karo 💸"** button aata hai. Dabate hi bill ban jata hai aur payment methods aa jate hain. Staff ko toast aata hai — "Table X ne bill manga".
2. **Waiter/cashier floor se:** Floor screen par jis table ka sab serve ho gaya, uske card par **"💸 Payment collect karo"** button dikhega — ek tap me bill banega aur payment screen khul jayegi. Waiter bhi payment collect kar sakta hai, sirf cashier ka wait nahi karna.
3. **Table khol ke:** table card tap karke andar **Generate bill** button hai.

Phir:
1. Bill me saare item, total, GST (CGST + SGST) automatic judta hai.
2. **Customer ke phone par payment methods aa jate hain** — UPI QR / Cash / Card (jo restaurant ne on rakhe hain).
3. Customer **UPI QR scan** karke pay kare to paisa **seedha restaurant ki UPI ID par** jayega, amount pehle se bhara hoga. Cash/card counter par hoga.
4. Paisa mil jaye to waiter/cashier sahi button dabaye — **"UPI mila — confirm" / "Cash mila — confirm" / "Card mila — confirm"**. Method bill aur receipt par record ho jayega.
5. Table free ho jayegi, agla customer baith sakta hai. Receipt print/tear wala screen aa jayega (8.6 dekho).

> **Note:** Bill banne ke baad naya order nahi hoga jab tak bill clear na ho — customer ko screen par ye saaf dikhega. Kuchh aur chahiye ho to pehle waiter ko bula le, bill baad me banao.

> **Payment note:** Abhi **direct UPI QR** chalega — koi Razorpay/online gateway nahi hai, paisa seedha restaurant ke UPI par aata hai, beech me koi cut nahi. Gateway baad me Karan decide karega.

### 8.2 Payment settings — restaurant admin khud badle (UPI ID + methods)
Ye setting sirf **restaurant admin login** se badalti hai. Waiter/kitchen/cashier ko ye dikhega hi nahi — paisa kahan jayega, ye sirf malik/admin tay karega.

1. Admin login karo → **Admin** tab kholo.
2. Upar **Payment settings** wala card milega.
3. **Apni UPI ID** daalo — PhonePe/GPay/Paytm me jo ID dikhti hai wahi (jaise `naam@okhdfcbank`).
4. Jo methods lene hain wo **ON** karo — **UPI QR / Cash / Card**. Kam se kam ek on rehna chahiye.
5. **"Payment settings save karo"** dabao.

Save karte hi customer ke bill screen par **turant** naya QR/methods dikhne lagenge — app band karke kholna nahi padega. UPI ID khali chhodi to QR dikhega hi nahi, sirf cash/card chalega — galat QR kabhi nahi banega.

> **Dhyan do:** UPI ID badalna matlab paisa dusre account me jayega. ID daalne ke baad ek chhota test payment (₹1 wala dummy bill) karke pakka kar lo ki paisa sahi jagah aaya.

### 8.3 Payment verification — paisa aaya, pakka kaise karein?
Direct UPI QR me paisa seedha restaurant ke UPI par jata hai, isliye TableTurn ko khud nahi pata chalta ki payment hua. Iske liye **claim + verify** wala tareeka hai:

1. Customer UPI se pay karke apne phone par **"Payment ho gaya ✓"** dabayega. Chahe to **UTR / reference number (12 digit)** bhi daal dega — ye uske UPI app me payment kholne par milta hai.
2. Staff screen par **"Payment verify"** list me claim aa jayega — table, amount, UTR aur time ke saath. Customer ke phone par "Staff confirm kar raha hai…" dikhega.
3. Staff **apne UPI app / bank account me** dekhe: wahi **amount** aaya hai? **UTR** match ho raha hai?
   - **Ha, mil gaya** → **"Payment mil gaya — confirm"** dabao. Bill paid, receipt customer ke phone par aa jayegi.
   - **Nahi dikha / amount galat** → **"Payment nahi aaya"** dabao. Customer ko polite message jayega — wo UTR daal ke dobara batayega ya counter par dikhayega.
4. Ek hi UTR se **do bill clear nahi honge** — system khud rok dega. Koi purana screenshot/UTR dobara chalane ki koshish kare to pakda jayega.

> **Sabse zaroori niyam:** Customer ke **screenshot par kabhi bharosa mat karo** — fake screenshot banana aasan hai. Hamesha **apne phone ke UPI app / bank statement me** amount aur UTR khud dekho, tabhi confirm dabao.

**Rush hour tips:**
- Counter par ek phone hamesha khula rakho jisme UPI app ke notifications dikhte hon — claim aate hi amount match karke confirm kar do, 10 second lagta hai.
- UTR wala claim sabse tez verify hota hai — customer ko bolo "UTR daal do, turant ho jayega".
- Payment dikhne me kabhi-kabhi 1–2 minute lagta hai. Turant reject mat karo, pehle app refresh karke dekho.

### 8.4 Auto verification (bank SMS) — FREE, haath lagaye bina confirm
Upar wala manual tareeka hamesha chalega. Uske upar ek **free auto** tareeka bhi hai: restaurant ke phone par aane wala **bank credit SMS** TableTurn ko bhej do, payment khud confirm ho jayega.

**Kaise kaam karta hai:**
1. Customer pay karke "Payment ho gaya" dabata hai (claim ban gaya).
2. Restaurant ke phone par bank ka credit SMS aata hai — "Rs.261.46 credited… UTR 5123…".
3. Forwarder app wo SMS TableTurn ko bhej deta hai. Amount (+UTR) ek hi pending claim se pakka match ho to **bill khud paid** ho jata hai, customer ko receipt mil jati hai, staff ko "auto-confirm" ka message aata hai.
4. Match pakka na ho (jaise do table ka bill same amount ka) to **khud confirm nahi hoga** — SMS staff ki Payment verify list me evidence ki tarah dikhega, staff ek tap me sahi table confirm kar dega.

**Setup (sirf admin, 5 minute):**
1. Admin login → **Admin** tab → **Auto verification (bank SMS)** card kholo. Wahan **Webhook URL** aur **Secret token** milega.
2. Restaurant ke Android phone par (jis number par bank/UPI credit SMS aata hai) Play Store se koi **SMS-forwarder app** lagao.
3. App me filter banao: sirf **bank/UPI sender** (jaise HDFCBK, SBIINB, PAYTM) ke SMS forward hon — personal SMS bilkul nahi.
4. URL me webhook URL daalo, method **POST**, header **x-tableturn-token** me secret token, body JSON: `{"sender":"%sender%","body":"%message%"}` (app ke hisaab se naam thode badal sakte hain).
5. Card me **Parser test** box hai — koi purana bank credit SMS chipka ke dekho, amount/UTR sahi nikal raha hai ya nahi. Test se kuchh confirm nahi hota.
6. Ek asli chhota payment karke poora flow test karo.

**Dhyan rakho:**
- Wo phone **hamesha ON aur internet par** rakho. Forwarder app ke liye **battery optimization OFF** karo, warna phone app ko sula dega aur SMS late jayega.
- Secret token kisi ko mat bhejo. Leak lage to card se **Token regenerate** karo aur app me naya daalo.
- SMS na aaye / phone band ho to ghabrana nahi — **manual verification (8.3) hamesha backup hai**.
- Aage chalke poora automatic chahiye to payment gateway (Razorpay UPI QR ~0.99% + GST, ya Cashfree) lag sakta hai — usme har payment par chhota cut lagega. Abhi direct UPI + SMS bilkul free hai, isliye yahi rakha hai.


### 8.5 TableTurn subscription (monthly)
- Abhi **koi charge nahi hai** — har restaurant **free/trial** se shuru hota hai, amount set nahi hota. Pricing Karan baad me tay karega.
- Jab pricing chalu hogi, **owner (Karan)** har restaurant ka monthly amount, start/renewal date aur status set karega. Payment milne par owner "paid" mark karega (date + UPI/cash note ke saath), agla renewal ek mahina aage badh jayega.
- Restaurant admin apna status aur agla due date **Admin tab me read-only** dekh sakta hai — wahan se badla nahi ja sakta.
- Renewal due ho jaye to sirf **warning** dikhegi — **restaurant band nahi hoga**, order/billing sab chalta rahega. Warning dikhe to Karan se baat karke renew kar lo.

> [Screenshot: Bill screen — GST ke saath]

### 8.6 Receipt print — mazedaar wala tareeka
Bill paid hone par screen par **Payment Successful** aata hai, upar printer ki slot dikhti hai:

1. **Print receipt** dabao.
2. Button par **Printing...** dikhega.
3. Receipt kagaz ki tarah slot se **bahar nikalti hui** dikhegi — restaurant ka naam, order number, PAID, bada total, date/time, item list, subtotal, GST, TOTAL, "Have a nice day!" aur barcode ke saath.
4. Do button aayenge:
   - **Re-print receipt** — ek aur copy chahiye to.
   - **Tear receipt** — receipt phat kar gir jayegi, screen fresh copy ke liye taiyaar ho jayegi.

Ye animation customer ko dikhane ke liye bhi achha hai — bill pakka wala feel aata hai.

> [Screenshot: Receipt print animation — Payment Successful]

### 8.7 Asli thermal printer se print (58mm / 80mm)
Thermal printer hai to asli parchi bhi niklegi:

1. Printer ko counter wale computer/phone se connect karo (USB ya Bluetooth, printer ke hisaab se).
2. Bill screen par **Print** dabao.
3. Print window khulegi. Pehli baar ye settings check karo:
   - **Printer:** apna thermal printer chuno.
   - **Paper size:** printer ke hisaab se **58mm ya 80mm** chuno.
   - **Margins: None** (koi margin nahi).
   - **Scale: 100%**.
   - **Background graphics: ON** (tick karo) — warna design halka aayega.
4. Print karo. Parchi par wahi bill aayega jo screen par dikha.

**Printer nahi hai?** Koi baat nahi:
- Bill screen par dikha do, customer counter par pay kare.
- Zaroorat pade to normal printer par **A4** me bill print ho jata hai (print window me A4 chuno).

> [Screenshot: Browser print settings — 58/80mm]

### 8.8 Order cancel karna — reason zaroor
Order cancel karne par system **reason puchega** — bina reason cancel nahi hoga:
1. Kitchen/Floor par order ke **Cancel** button dabao.
2. Reason chuno — *Customer ne mana kiya / Item out of stock hai / Galat order ban gaya / Zyada time lag raha tha / Other* (Other hai to likhna padega).
3. **"Order cancel karo"** dabao.

Reason customer ko uske phone par dikhega, kitchen/floor par cancelled order ki list me rahega, aur **Day summary me "Cancel hue order"** table me reason + kisne cancel kiya, sab record rahega. Isse pata chalta hai cancel zyada kyun ho rahe hain — stock ka issue hai ya time ka.

> Cancel sirf **Placed/Accepted** order ka hota hai (banana shuru hone ke baad nahi), aur sirf waiter/cashier/admin kar sakta hai — kitchen nahi.

---

## 9. Roz ka kaam — subah aur raat

### Subah (restaurant khulte hi) — 5 minute
- [ ] Kitchen tablet + counter phone par **staff login** karo, charger lagao.
- [ ] Admin tab me **Restaurant open** hai check karo (raat ko band kiya tha to subah open karna mat bhoolo).
- [ ] **Menu availability** check karo — jo item aaj nahi hai, OFF karo.
- [ ] **Tables check** — saari table free dikhni chahiye. Koi table purane bill par atki hai to close karo.
- [ ] Ek **test scan** karo kisi ek table par — menu khul raha hai?
- [ ] Thermal printer hai to kagaz (roll) check karo.

### Raat (band karne se pehle) — 5 minute
- [ ] Saari table ke bill **Paid/Close** karo, koi table open na rahe.
- [ ] **Day Summary** dekho — aaj ki total sale, kitne order hue.
- [ ] **Cash milan** karo — galle ka cash + UPI, day summary se milao. Fark aaye to note karo, Karan ko batao.
- [ ] Kal ke liye menu availability theek karke jao (jo item kal nahi hoga, OFF).
- [ ] Admin tab se **Restaurant band** kar do — raat ko QR scan karne wale ko band ka message + timing dikhega, fake order nahi aayega.

---

## 10. Problem aaye to kya karein

| Problem | Pehle ye karo | Phir bhi na ho to |
|---|---|---|
| **QR scan nahi ho raha** | QR par roshni theek karo, camera saaf karo, QR ganda/phata hai to naya print lagao. Customer ke phone me internet hai? check karo. | Table number bata kar Karan ko call karo. |
| **Order kitchen me nahi dikh raha** | Kitchen tablet ka internet + login check karo, page refresh karo. Customer ne order confirm kiya tha? uske phone par status dekho. | Screenshot lekar Karan ko bhejo (table no. + time ke saath). |
| **Dusra phone blocked hai** | Ye session lock hai — sahi hai. Dusre ko order karna hai to staff screen se **Allow new device** karo. | — |
| **Bill galat bana hai** | Item/price menu me check karo. Bill close karne se pehle admin se theek karwao. Paid ho gaya hai to day summary me note karo. | Karan ko batao — bill number + kya galat hai. |
| **Printer nahi chal raha** | Printer ON hai? Kagaz hai? Cable/Bluetooth connected hai? Print settings: paper 58/80mm, margins None, scale 100%. Dusra printer select to nahi ho gaya? | Bill screen par dikha kar kaam chalao, Karan ko batao. |
| **Internet gaya** | Mobile data hotspot se kitchen tablet chalao. Customer order nahi kar payega — tab tak waiter kagaz par order le. Internet aate hi system wapas normal. | Lamba band rahe to Karan ko batao. |
| **Fake order aaya** | Table par customer nahi hai to **Verify + Accept mat karo**. Table session **Close/kick** kar do. Baar-baar aaye to **Change QR** karo (naya QR print lagana padega) ya PIN mode ON karne ke liye Karan se bolo. | Karan ko batao kis table par, kab aaya. |
| **Password bhool gaye** | Khud guess karke account lock mat karo. | Karan ko call karo — wo owner dashboard se password reset karega. Naya password milte hi safe jagah rakho. |
| **Customer ka phone band ho gaya, bill atka hai** | Staff screen se us table ka bill banao, counter par payment lo, table Close karo. | — |
| **Item customer ko dikh nahi raha** | Menu me item ki **Availability ON** hai? Category sahi hai? Save kiya tha? | Screenshot Karan ko bhejo. |

**Golden rule:** Problem ho to pehle **screenshot + table number + time** note karo. Ye teen cheez hogi to Karan turant samajh jayega.

---

## 11. 30-minute onboarding script (Karan ke liye)

Restaurant par jaakar setup karne ka minute-by-minute plan:

| Time | Kya karna hai |
|---|---|
| **0–5 min: Intro** | Owner se milo. TableTurn simple shabdon me samjhao: "Customer QR scan karega, order kitchen me aayega, bill automatic." Apne phone par demo dikhao. Kya-kya chahiye confirm karo (tablet/phone, internet, printer hai ya nahi). |
| **5–12 min: Menu** | Owner ke saath menu bharo — category, item, price, veg/non-veg, photo. Jo item aaj nahi hai, availability OFF. Owner ko khud ek item add karwao taaki seekh jaye. |
| **12–18 min: QR** | Tables ka QR print karo (A4, 4/page), table par lagao. Har table par **test scan** karo. Owner ko Change QR aur "QR photo social media par nahi" wala rule samjhao. |
| **18–25 min: Practice order** | Ek dummy order end-to-end chalao (Section 12). Kitchen ko Accept → Preparing → Ready → Served sikhado. Cashier ko bill + receipt print + thermal print (agar printer hai) sikhado. Verify+Accept aur Allow new device dikhao. |
| **25–30 min: Doubts + checklist** | Owner/staff ke sawal lo. Daily open/close checklist (Section 9) samjhao. One-page checklist counter par chipkao. Support number do. Password safe rakhne ki salah do. |

**Jaane se pehle confirm karo:**
- [ ] Owner khud login kar pa raha hai
- [ ] Ek practice order pura ho gaya
- [ ] Saare QR test scan ho gaye
- [ ] Staff ko apna role samajh aa gaya
- [ ] One-page checklist counter par lagi hai

---

## 12. Practice order (dummy order — zaroor karo)

Asli customer se pehle ek dummy order chalao. Isse sabko haath saaf ho jayega:

1. Kisi ek table par baitho, apne phone se **QR scan** karo.
2. Menu se 2 item add karo (ek veg, ek drink), order confirm karo.
3. Kitchen tablet par order aaya? Staff **Verify + Accept** kare.
4. Kitchen: **Accept → Preparing → Ready** dabaye. Apne phone par status badalta dekho.
5. Waiter khana (ya khaali plate) table par laye, **Served** karo.
6. Dusre phone se wahi QR scan karo — blocked dikhega. Staff **Allow new device** kare, phir dusra phone bhi order karke dekhe.
7. Counter par **bill banao** — GST jud kar total check karo.
8. **Payment Successful** screen par **Print receipt** dabao, receipt nikalti dekho. **Re-print** aur **Tear** bhi try karo.
9. Thermal printer hai to asli parchi print karo — settings Section 8.7 wali.
10. Bill **Paid/Close** karo. Table free dikhni chahiye.
11. **Day Summary** me ye order dikha? Check karo.

Sab ho gaya matlab restaurant live hone ke liye taiyaar hai. 🎉

---

## 13. Safety — ye galti kabhi mat karna

1. **Demo password real restaurant ko kabhi mat do.** Har restaurant ka apna alag, strong password.
2. **Apna password kisi ko mat batao** — staff ko bhi admin password nahi, unka apna role login do.
3. **Table QR ki photo social media / status par mat dalo** — bahar se fake order aayega.
4. Password kagaz par likh kar counter/monitor par mat chipkao.
5. Staff chhod kar jaye to Karan ko batao — uska login band/reset karwana hai.
6. Bill me GST rate galat lage to turant Karan ko batao, khud settings mat chhedo.

---

## 14. Support — madad chahiye to

**Karan ko call/WhatsApp karo:** [Karan ka number yahan likhein]

Message me ye teen cheez bhejo, kaam turant hoga:
1. **Screenshot** — jahan atke ho wahi screen ka.
2. **Table number** — kis table par problem hai.
3. **Time** — kab hua.

Example: *"Bhai, Table 5 ka order kitchen me nahi dikh raha, 8:40 PM. Screenshot bheja hai."*

---

## 15. One-Page Checklist (counter par chipkao)

### Subah khulte hi
- [ ] Kitchen tablet + counter phone login, charger laga
- [ ] Menu availability check (jo nahi hai, OFF)
- [ ] Saari table free hain?
- [ ] Ek table ka test scan
- [ ] Printer roll check

### Order aaye to
- [ ] Pehla order: table par customer dekho → **Verify + Accept**
- [ ] Kitchen: **Accept → Preparing → Ready**
- [ ] Waiter: khana table par → **Served**
- [ ] Dusra phone atke to: **Allow new device**

### Bill ke time
- [ ] Table ka bill banao, GST total check karo
- [ ] Counter par payment lo (abhi pay-at-counter)
- [ ] **Print receipt** → parchi do (Re-print = dusri copy, Tear = phado)
- [ ] Bill **Paid/Close** — table free

### Raat band karne se pehle
- [ ] Saare bill close, koi table open nahi
- [ ] **Day Summary** dekho
- [ ] Cash + UPI milan karo

### Problem ho to
- [ ] Screenshot + table number + time → Karan ko bhejo: [number]
- [ ] Fake order: Accept mat karo → table **Close/kick** karo
- [ ] Password bhool gaye: guess mat karo, Karan ko call karo

**Yaad rakho:** QR photo social media par nahi • Password kisi ko nahi • Demo password real restaurant ko nahi

---

## 16. Naye features — open/close, staff management, phone par install (29 Dec 2026)

### Restaurant open / closed (Admin tab)

Chhutti hai, kitchen band hai, ya private party hai — restaurant ko TableTurn par **band** kar sakte ho:

1. Admin login → **Admin tab** → sabse upar **Restaurant open / closed** card.
2. Toggle **OFF** karo = restaurant band. **Timing note** me apna time likho, jaise `11 AM – 11 PM` ya `Sunday band`, phir **Timing save karo**.
3. Band hone par customer QR scan karega to use band hone ka message + timing dikhega, **naya order nahi hoga**.
4. Jo table pehle se chal rahi hai uska **bill, payment aur receipt normal chalega**. Staff login bhi chalta rahega.
5. Dobara kholna hai to toggle **ON** kar do — turant order chalne lagega. Customer ke khule phone par bhi message khud badal jayega.

> Subah restaurant kholte hi toggle ON check karna aadat bana lo, raat ko band karte time OFF. Ye sirf admin kar sakta hai — waiter/kitchen/cashier nahi.

### Staff management (Admin tab)

Waiter/kitchen/cashier ke login ab restaurant admin khud bana sakta hai, Karan ko call karne ki zaroorat nahi:

1. Admin tab → **Staff management** card — saare staff login list me dikhenge.
2. **Naya staff login banao**: email + role (waiter/kitchen/cashier) + password (kam se kam 8 characters). Password staff ko safe tareeke se do.
3. Staff chala gaya to uske naam ke saamne **Remove** dabao — login turant band ho jayega.
4. Password bhool gaya to **Password reset** se naya password set kar do — purana turant band.
5. **Admin login sirf Karan (owner) bana sakta hai** — admin apna ya dusre admin ka login yahan se nahi badal sakta.

### Phone par TableTurn install karo (app jaisa)

TableTurn ab phone ki home screen par app ki tarah lag sakta hai — Play Store ki zaroorat nahi:

1. Phone ke Chrome me staff page kholo: `https://tableturn.karanrajbhar.in/staff`
2. Chrome menu (⋮) → **Install app** / **Add to Home screen** dabao.
3. Home screen par TableTurn icon aa jayega — ek tap me seedha staff page khulega.
4. Internet band ho to ek saaf "offline" message dikhega. Order/bill ka data hamesha server se fresh aata hai — purana data kabhi nahi dikhega.

Customer ko kuch install nahi karna — wo pehle ki tarah QR scan karke order karega.

### Day summary — payment split aur total check

Day summary me ab **Payment method split** table hai: UPI, Cash, Card, Online — har method ke kitne bill aur kitni rakam. Neeche **Total check** line batati hai ki split ka total revenue se mil raha hai ya nahi (✓ = sab sahi). Raat ko cash milan karte time yahi table dekho: galle ka cash = Cash wali rakam, UPI app ka total = UPI wali rakam.

**Cancel hue order** ki list bhi day summary me hai — reason aur kisne cancel kiya, sab ke saath.

### Subscription renewal reminder

Renewal date se 3 din pehle (ya date nikal jaye to) admin ko upar ek reminder banner dikhega. Ye sirf yaad dilana hai — **kaam band nahi hoga**. Banner us din ke liye band kar sakte ho (× dabao), agle din phir dikhega jab tak renew na ho. Renew karne ke liye Karan se baat karo.

### Owner dashboard — proper control panel (Karan ke liye)

Owner dashboard (https://tableturn.karanrajbhar.in/owner) ab 5 tab wala proper control panel hai. Phone par tab neeche milte hain, badi screen par upar. Har kaam saaf form (modal) me hota hai — galti ho to form ke andar hi message dikhta hai, browser popup kabhi nahi aata.

- **Overview** — sab restaurants mila ke: active/disabled/abhi-band/trial count, aaj ki sale + orders, is mahine ki sale, pichhle 7 din ki sale ke bars, aaj ka payment split (UPI/Cash/Card/Online), subscription dues (overdue laal me), aur recent activity (subscription payments + aaj ki restaurant-wise sale). Kisi naam par tap karo to us restaurant ki detail khul jati hai.
- **Restaurants** — naam se search, All/Active/Disabled/Trial filter, naya restaurant onboard. **Detail dekho** me sab kuch ek jagah: profile (naam/GST/timing/plan — edit bhi yahin se), tables/menu/staff count, aaj + mahine ki sale, payment settings (UPI ID + methods, badal bhi sakte ho), SMS Auto status (token set hai ya nahi — token ki value kabhi nahi dikhti), subscription set/paid, staff list + admin login handover info (email + login page; password kabhi nahi dikhta), staff add, admin password reset, open/close, aur **Archive (disable)** — data delete nahi hota, kabhi bhi wapas enable kar sakte ho.
- **Sales** — date range chuno (ek baar me zyada se zyada 62 din; Aaj / Last 7 days / Is mahine ke shortcut bhi hain): total sale, orders, bills, average bill, payment split, restaurant-wise table (UPI/Cash/Card/Online alag-alag), cancel hue order reason ke saath, aur **CSV download** button.
- **Subscriptions** — sab restaurants ka plan/status/amount/renewal/last-paid ek list me, due wale sabse upar aur highlight me. Upar due count, overdue count aur monthly expected total. Yahi se subscription set aur paid mark hota hai.
- **Settings** — owner email; password yahan se change nahi hota (wo Render ke environment variables me hai — badalna ho to Render dashboard se env badal ke redeploy karo, ye baat screen par saaf likhi hai). Global defaults (GST 5%, language English), demo restaurant enable/disable, system health (server, database type, Razorpay configured hai ya nahi), aur guide ke baare me honest note (PDF app ke andar nahi hai, isliye download link nahi diya gaya).

Language upar wale switch se EN / हिं / Hinglish — default English rehta hai.


## 17. Staff app (APK v1.2.0) aur navigation (29 Dec 2026)

### Staff APK v1.2.0 — kya-kya hai

Karan jo APK dega wo **v1.2.0** hai. Usme web wala hi login chalega (email + password jo admin ne diya):

- **Kitchen board** — naye order, Accept → Preparing → Ready, cancel reason ke saath.
- **Floor & billing** — table ki haalat, bill banana, payment confirm (UPI claim verify bhi), receipt.
- **Menu photos** — dish ki photo app me bhi dikhegi, jaise customer ko dikhti hai.
- **Receipt screen** — payment ke baad receipt, share/print ke liye.
- **Language** — EN | हिं | Hinglish, jaise web par. Default English.
- **Restaurant open/closed** aur **staff management** jaise admin kaam web Admin tab se hi honge — app roz ke kaam (order/bill) ke liye hai.

APK install karte time Android "unknown app" warning de to **Install anyway** dabao — ye Karan ki di hui file hai, Play Store par nahi hai. Naya version aaye to purana hata kar naya lagao, login dobara karna padega.

### Navigation — back button aur refresh (web)

- **Customer page:** neeche Menu / Bag / Orders button hai. Phone ka **back button** dabane se pehle khula item/bill band hoga, phir pichli screen — customer seedha bahar nahi jayega. Page **refresh** ho jaye to wahi screen (Bag/Orders) dobara khulegi, bag ka saaman bhi yaad rahega.
- **Staff page:** upar Kitchen / Floor & billing / Day summary / Admin tab hai. Refresh karne par **wahi tab** khulega jisme the. Back button se pichle tab par ja sakte ho.
- Koi screen galti se khul jaye jo aapke role ki nahi hai (jaise kitchen login se Admin), to system khud aapki home screen khol dega aur bata bhi dega — atakne wali baat nahi hai.
- Galat link khul jaye to "Ye page nahi mila" screen par **Home** aur **Staff login** button milenge.


## 18. Settings aur Themes — ⚙️ button (29 Dec 2026)

Har screen (customer, staff, malik, owner) ke neeche-dahine kone me ek gol **⚙️ Settings button** hai. Use dabane se settings khulti hain. Ye settings **usi phone par save** hoti hain — har staff apne phone par apni pasand rakh sakta hai, dusre ke phone par asar nahi padta.

### Kya-kya badal sakte ho

- **Language** — EN | हिं | Hinglish. Default English hai; badalte hi poori screen usi bhasha me ho jati hai.
- **Theme** — ☀️ Light (cream, default) ya 🌙 Dark. Raat ki shift / kam roshni me Dark aankhon ke liye aaramdayak hai. Turant lag jata hai, page band karke kholne par bhi yaad rehta hai.
- **Accent colour** — Black (default), Orange, Green ya Blue. Main button aur highlight isi rang ke ho jate hain.
- **Sound & vibration** — Receipt sound (bill ready hone ki awaaz), Alert sound (naye order ki awaaz) aur Vibration, teeno alag-alag on/off.
- **Text size** — Normal ya Large. Bade akshar chahiye to Large kar do.
- **Install app** — Phone ki home screen par TableTurn add karne ka button. Agar button na dikhe to browser menu se **"Add to Home Screen"** choose karo.
- **Help / About / Privacy / Terms** — guide ka naam, app ki jaankari, version aur chhoti si privacy/terms yahin milti hai.
- **Log out** — login ke baad settings se bhi logout kar sakte ho (confirm karke).

### Restaurant branding (sirf malik/admin)

Admin login se settings kholo to neeche **Restaurant branding** section dikhega (waiter/kitchen/cashier ko nahi dikhta):

1. **Restaurant logo** — "Logo choose karo" dabakar photo chuno. Photo apne aap chhoti (compress) ho jati hai. Logo customer ke menu page par restaurant ke naam ke saath dikhta hai. Hatana ho to "Logo hatao".
2. **Receipt footer message** — receipt ke neeche dikhne wali apni line, jaise "Dhanyavaad! Phir aaiye 🙏" (zyada se zyada 120 akshar).
3. **GSTIN** — restaurant ka 15 akshar wala GST number, receipt par chhapne ke liye. Galat format save nahi hoga.

Teeno bhar kar **Save branding** dabao. Khali chhodne se wo cheez default par wapas chali jati hai. GSTIN aur UPI ID hamesha dhyaan se check karke save karo — galat jaankari ki zimmedari restaurant ki hai.

> Note: Customer ki receipt (kagaz wali) hamesha safed hi rehti hai — Dark theme sirf phone ki screen ke liye hai, print ke liye nahi.


## 19. Naye features — demo reset, guide download, printer test, SMS ₹1 test, multiple order, printing/reprint, order limit, table management (29 Dec 2026)

### Demo data reset (sirf Karan / Owner)
Owner Dashboard → **Settings** → Demo restaurant card → **Demo data reset karo**. Confirm karne ke liye **RESET** type karna padega. Demo ke saare order, bill aur payment claim saaf ho jayenge; menu, tables (T1–T6) aur staff login wapas seed jaise ho jayenge. **Asli restaurants ko kuchh nahi hoga** — reset sirf demo restaurant par chalta hai, kisi aur ka data chhuta hi nahi.

### Guide PDF app ke andar se download
- **Owner:** Owner Dashboard → Settings → Onboarding guide → **Guide PDF download karo**.
- **Malik (admin):** Malik Dashboard → 🖨️ Printing card ke neeche **Guide PDF download karo**, ya ⚙️ Settings → Help → **Guide PDF download karo**.
- Guide sirf owner aur restaurant admin ko milti hai — waiter/kitchen/cashier ko nahi.

### Printer test (malik)
Malik Dashboard → 🖨️ Printing card → **Printer test 58mm** ya **Printer test 80mm**. Test receipt par saaf **TEST PRINT — ye asli bill nahi hai** likha aata hai, sample item ke saath. Thermal print dabakar apna printer select karo. Asli bill isse chhuta nahi.

### SMS Auto ₹1 test + last match status
Malik Dashboard → 📩 SMS Auto card me ab **Last match status** dikhta hai — aakhri bank SMS kab aaya, auto-match hua ya nahi, kitne amount ka tha, kis bill se match hua. Setup check karne ke liye wahi card me **₹1 test** ke steps diye hain: forwarder ready karo, dusre phone se ₹1 (ya bill ke exact amount) ka test payment karo, 1 minute me Last match status dekho. Match na ho to Floor screen par SMS evidence se ek tap me confirm kar sakte ho.

### Multiple order — ek table, kai order
- Customer bill bane tak dusra, teesra order de sakta hai. Orders screen par saare order alag-alag status ke saath dikhte hain (Order #1, #2…) aur upar **Aur order karo** button hai.
- Bill me saare served order judte hain. Bill ban jane ke baad naya order band — payment ke baad hi naya session.
- Kitchen board par order time ke hisaab se lage hain — purana pehle, sabse purana laal highlight ke saath ("Sabse purana order — pehle ye banao"). Har card par table number aur queue number saaf dikhta hai.
- Floor par har table ke kul order, kitchen me kitne, served kitne — sab dikhta hai.
- Double-tap se duplicate order nahi banta. Dusra phone bina staff approval order nahi kar sakta.

### Bill split — 2 hisse
Customer do hisso me pay karna chahe to staff table kholkar **Bill 2 hisso me baanto** dabaye, pehle hisse ka amount daale — dusra apne aap bachega. Customer ki payment screen par dono hisse dikhte hain, UPI QR bache hue hisse ke amount ka banta hai. Staff har hissa alag collect kare (UPI/Cash/Card); dono hisse milte hi bill paid aur table free.

### Printing settings (malik decide karega)
Malik Dashboard → 🖨️ Printing card (Karan owner dashboard se bhi badal sakta hai):
- **Default paper size** — 58mm / 80mm / A4.
- **Receipt copies** — default kitni copy.
- **Payment hote hi bill auto-print** on/off; **naya order aate hi KOT auto-print** on/off.
- **Receipt header/footer** apni line; logo, GSTIN, table/order id dikhana hai ya nahi.
- **Reprint par DUPLICATE watermark** on/off.
- **Ek bill max kitni baar print (1–10, default 3)** — ye malik decide karega.

### Reprint control — reason mandatory
Pehla print seedha hota hai. **Dusre print se reason mandatory hai** — Customer ne manga / Printer jam / Bill kho gaya / Other (likhna padega). Har print server par log hota hai (kisne, kab, reason). Limit khatam hone par print band — sirf malik (admin) override kar sakta hai. Reprint wali receipt par **DUPLICATE / REPRINT · Print #N** chhapta hai. Reports me **Reprint report** dikhta hai — kitne bill/KOT reprint hue aur kis reason se. KOT reprint par bhi yahi rule hai.

### Order limits (quantity validation)
Malik 🖨️ Printing card ke neeche order limit set kar sakta hai: ek item max quantity (default 20), ek order me max alag item, kul max quantity, ek table par max active order, aur minimum order amount (optional). Customer ka quantity button limit par ruk jata hai aur message aata hai; server bhi galat quantity (0, negative, fraction, bahut zyada) aur band item reject karta hai. Price hamesha menu se aata hai — customer price badal hi nahi sakta.

### Table management — sirf malik
Table add/edit/hataana, QR change aur QR print — ye sab **sirf malik (admin)** kar sakta hai (Karan owner dashboard se bhi table add kar sakta hai). Waiter, kitchen aur cashier ko ye button dikhte hi nahi, aur server bhi unhe rokta hai.
- Malik Dashboard → ▦ Tables & QR: **Nayi table add karo** (number/naam, capacity — kitne log, section/area jaise AC/Family/Baher).
- **Ek saath kai table** — 1 se 20 table ek baar me, number apne aap aage badhta hai.
- Har table par **Table edit karo**, **Table band/chalu karo** (band table par guest order nahi hoga), **Table hatao**.
- **Occupied table delete nahi hogi** — pehle bill/payment karke session band karo.
- QR sheet print (A4) wahi se hota hai.

### Role permission — kisko kya milega
| Kaam | Malik (admin) | Waiter | Kitchen | Cashier | Karan (Owner) |
|---|---|---|---|---|---|
| Table add/edit/hataana, QR change/print | Haan | Nahi | Nahi | Nahi | Table add haan |
| Menu item/price/photo/availability | Haan | Nahi | Nahi | Nahi | Nahi |
| Staff login banana/hataana | Haan | Nahi | Nahi | Nahi | Haan |
| Payment/UPI setting, SMS Auto | Haan | Nahi | Nahi | Nahi | Payment haan |
| Printing settings + order limit | Haan | Nahi | Nahi | Nahi | Haan |
| Restaurant settings (naam/GST/open-band/PIN) | Haan | Nahi | Nahi | Nahi | Haan |
| Guide PDF download | Haan | Nahi | Nahi | Nahi | Haan |
| Order accept/prepare/ready | Haan | Nahi | Haan | Nahi | Nahi |
| Serve, floor, table open, device allow | Haan | Haan | Nahi | Haan | Nahi |
| Bill banana, payment collect/verify, split | Haan | Haan | Nahi | Haan | Nahi |
| Bill/KOT print (limit + reason rule) | Haan + override | Haan | KOT haan | Haan | Nahi |
| Reports / day summary | Haan | Nahi | Nahi | Haan | Haan |
| Demo data reset | Nahi | Nahi | Nahi | Nahi | Haan |
---

*TableTurn Setup Guide — Karan ke dwara taiyaar. Payment setup Karan ke saath decide hoga — abhi pay-at-counter.*

## 20. P0 features — roz ke restaurant kaam (29 Dec 2026)

### Menu variants, add-ons aur diet mark
- Item me **Half/Full** jaise variants aur **Extra butter/cheese** jaise add-ons lag sakte hain. Malik Admin → Menu → item par **Variant/Add-on** button se set karta hai, format: `Half:149, Full:249` aur `Extra butter:20`.
- Customer order karte time size + extra chunta hai; price bill aur KOT dono par sahi aata hai.
- Har item par **veg (hara) / non-veg (lal) / egg (peela)** mark dikhta hai. Malik diet type set karta hai. Customer **Veg only** filter se sirf veg item dekh sakta hai.
- **Sold out** ek tap me: waiter, kitchen ya malik item ko sold out mark kar sakta hai (kitchen screen par bhi panel hai). Customer ko item grey dikhta hai, order nahi hota.
- Item note ke ready chips: **Kam mirchi, Jain, No onion** aadi — customer tap kare ya khud likhe; note KOT aur kitchen card par bada dikhta hai.
- **CSV menu import** (malik): Admin → Menu me template download karo, Excel me bharo, file chuno, **Preview** dekho (galti wali line number ke saath dikhti hai), phir Import. Same naam wala item update ho jata hai.

### Customer quick call
Customer ek tap me **Waiter bulao / Paani chahiye / Bill chahiye** bhej sakta hai. Staff Floor screen par call card aata hai, kaam ho jaye to **Ho gaya** dabao.

### Takeaway / Counter
Floor screen par **+ Naya takeaway order**: parcel ya counter order token number ke saath banta hai. Malik Admin → Billing settings me **packaging charge** set kar sakta hai, wo takeaway bill par alag line me aata hai.

### Table status aur transfer
Floor par table ke rang: **hara = free, narangi = order chal raha, gehra hara = ready, baingani = bill pending, lal = bill manga**. Guest dusri table par chala jaye to table khol kar **Table transfer** se poora order/bill nayi table par bhej do. Saare table QR ek A4 sheet par print karna pehle se hai (Admin → Tables).

### GST bill, FSSAI, bill number, void
- Bill par **CGST + SGST** alag-alag, **GSTIN** aur **FSSAI number** (malik Billing settings me dalta hai, 14 digit) chapta hai.
- Har bill ka number **B-000001** sequence me banta hai — beech me gap nahi aata.
- Bill cancel karna ho to **Void** hota hai, delete kabhi nahi. Void bill number sequence me rehta hai aur Z report me reason + naam ke saath dikhta hai. Paid bill void karne par refund method batana padta hai.

### Discount, void, NC — ek approval system
- Discount **% ya flat ₹** me, reason hamesha mandatory. Malik ne **staff limit** set ki hai (default 10%): limit ke andar waiter/cashier khud de sakta hai, usse zyada par **malik ka 4-digit PIN** lagega.
- **Void** aur **NC bill** (no-charge, staff khana/malik ke guest) par hamesha malik PIN + reason lagega.
- Malik apna PIN Admin → Billing settings → **Apna malik PIN** se set kare. PIN set na ho to staff bada discount/void/NC kar hi nahi payega — pehle PIN set karna zaroori hai.
- Discount GST se pehle katta hai, bill par line dikhti hai.

### Partial payment aur barabar hisse
- **Partial payment**: aadha cash, baaki UPI — har entry alag record hoti hai, bacha hua amount dikhta hai.
- **Barabar hisse**: bill 2–10 logo me barabar baant sakte ho (purana 2-hisse wala tareeka bhi hai).
- **Round-off** setting ON karne par bill total nearest ₹ ho jata hai, line bill par dikhti hai.

### Service charge — auto kabhi nahi (CCPA rule)
Service charge **default OFF** hai. Malik enable kare to bhi customer khud choose kare (₹0 / 5% / 10%) tabhi lagta hai. Bill me auto kabhi nahi judta — ye kanoon (CCPA) ka rule hai.

### Day-close Z report aur audit log
- Reports screen par **Z report**: aaj ki sale, cash/UPI collection, drawer me **expected cash**, aur exception list (discount/void/cancel/reprint — naam + reason ke saath).
- Raat ko drawer ka cash gino, amount dalo, **Din band karo** dabao. Farak (variance) record ho jata hai aur us din ke bill **lock** ho jate hain — baad me edit nahi honge. Din band sirf malik karta hai.
- **Audit log** (Admin, sirf malik): kisne kab cancel/discount/void/reprint/settings/order-confirm kiya — sab record, edit/delete nahi hota.
- Reports screen par **item-wise, category-wise, payment-wise** sale aur discount/void report date range ke saath milti hai.

### Staff PIN login
- Malik har staff ka **4-digit PIN + naam** set kar sakta hai (Admin → Staff → PIN set karo).
- Shared device par staff email + PIN se **fast login** kar sakta hai, aur login ke baad **Switch (PIN)** se bina logout kiye dusra staff aa sakta hai.
- Galat PIN baar-baar dalne par kuch der ke liye rukawat lag jati hai (rate limit).

### Kitchen timer aur alerts
- Har order par **timer** chalta hai: 15 minute par narangi, 25 minute par lal — late order turant dikhta hai.
- Order **cancel** ho to kitchen ko lal alert + sound: "ye mat banao". Order **ready** ho to waiter ko sound + toast.

> Demo restaurant me sab staff ka PIN **1234** hai (sirf demo ke liye). Asli restaurant me malik apna PIN khud set kare, demo PIN kabhi asli jagah mat rakho.
