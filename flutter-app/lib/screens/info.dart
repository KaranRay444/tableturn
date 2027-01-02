import 'package:flutter/material.dart';

import '../i18n.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Help / Privacy / Terms / About (v1.3.0). Plain, honest text — no
/// marketing claims. Body follows the app language.
class InfoScreen extends StatelessWidget {
  final String kind; // help | privacy | terms | about
  const InfoScreen({super.key, required this.kind});

  String get _title => switch (kind) {
        'privacy' => L.t('privacyWord'),
        'terms' => L.t('termsWord'),
        'about' => L.t('aboutWord'),
        _ => L.t('helpWord'),
      };

  List<(String, String)> get _sections {
    final lang = L.lang.value;
    final all = _content[kind]!;
    return all[lang] ?? all[AppLang.en]!;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(18, 12, 18, 4),
                child: Row(
                  children: [
                    CircleIconButton(
                      icon: Icons.arrow_back_rounded,
                      onTap: () => Navigator.pop(context),
                    ),
                    const SizedBox(width: 14),
                    TwoToneHeadline(
                        black: '$_title, ', grey: 'TableTurn', size: 23),
                  ],
                ),
              ),
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
                  children: [
                    if (kind == 'about') ...[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Row(
                            children: [
                              const LogoMark(size: 62),
                              const SizedBox(width: 16),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'TableTurn Restaurant',
                                      style: TextStyle(
                                        fontSize: 18,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                    Text(
                                      '${L.f('versionWord', {
                                            'v': '1.5.0'
                                          })}  •  in.karanrajbhar.tableturn',
                                      style: TextStyle(
                                        color: kGreyText,
                                        fontSize: 12.5,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                    ],
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            for (final (head, body) in _sections) ...[
                              Text(
                                head,
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w900,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                body,
                                style: TextStyle(
                                  color: kInkSoft,
                                  fontSize: 14,
                                  height: 1.45,
                                ),
                              ),
                              const SizedBox(height: 18),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      );
}

const Map<String, Map<AppLang, List<(String, String)>>> _content = {
  'help': {
    AppLang.en: [
      (
        'Daily flow',
        'Guest scans the table QR and orders. Kitchen accepts and cooks, waiter serves, cashier makes the GST bill and collects payment. Every screen updates live.',
      ),
      (
        'Payment claims',
        'When a guest says they paid by UPI, the claim appears on the Tables screen. Check your bank/UPI app first, then Confirm or Reject.',
      ),
      (
        'Re-printing a bill',
        'Open the receipt and tap Re-print. From the second print the app asks for a reason, and prints stop at the owner-set limit — only the owner (admin) can override.',
      ),
      (
        'Forgot password?',
        'Staff passwords are reset by the owner (admin) from the web dashboard. The owner password is reset by TableTurn support.',
      ),
      (
        'Something looks wrong?',
        'Pull down to refresh. If the server is waking up it can take ~30 seconds. Check Settings → Server URL if you were given a different address.',
      ),
    ],
    AppLang.hi: [
      (
        'रोज़ का तरीका',
        'गेस्ट टेबल QR स्कैन करके ऑर्डर करता है। किचन स्वीकार करके बनाता है, वेटर परोसता है, कैशियर GST बिल बनाकर भुगतान लेता है। हर स्क्रीन लाइव अपडेट होती है।',
      ),
      (
        'भुगतान दावे',
        'गेस्ट UPI से paid कहे तो दावा Tables स्क्रीन पर आता है। पहले बैंक/UPI ऐप जाँचें, फिर Confirm या Reject करें।',
      ),
      (
        'बिल फिर प्रिंट',
        'रसीद खोलकर Re-print दबाएँ। दूसरे प्रिंट से ऐप कारण पूछता है, और मालिक की तय सीमा के बाद प्रिंट रुक जाता है — सिर्फ़ मालिक (admin) override कर सकता है।',
      ),
      (
        'पासवर्ड भूल गए?',
        'स्टाफ़ पासवर्ड मालिक (admin) वेब डैशबोर्ड से reset करता है। मालिक का पासवर्ड TableTurn support reset करता है।',
      ),
      (
        'कुछ ग़लत लगे?',
        'नीचे खींचकर refresh करें। सर्वर जाग रहा हो तो ~30 सेकंड लग सकते हैं। अलग पता मिला हो तो Settings → Server URL जाँचें।',
      ),
    ],
    AppLang.hinglish: [
      (
        'Daily flow',
        'Guest table QR scan karke order karta hai. Kitchen accept karke banata hai, waiter serve karta hai, cashier GST bill banake payment leta hai. Har screen live update hoti hai.',
      ),
      (
        'Payment claims',
        'Guest UPI se paid bole to claim Tables screen par aata hai. Pehle bank/UPI app check karo, phir Confirm ya Reject karo.',
      ),
      (
        'Bill re-print',
        'Receipt kholke Re-print dabao. Dusre print se app reason poochta hai, aur malik ki set limit ke baad print ruk jata hai — sirf malik (admin) override kar sakta hai.',
      ),
      (
        'Password bhool gaye?',
        'Staff password malik (admin) web dashboard se reset karta hai. Malik ka password TableTurn support reset karta hai.',
      ),
      (
        'Kuchh galat lage?',
        'Neeche kheench ke refresh karo. Server jag raha ho to ~30 second lag sakte hain. Alag address mila ho to Settings → Server URL check karo.',
      ),
    ],
  },
  'privacy': {
    AppLang.en: [
      (
        'What this app stores',
        'Your login session, language, theme and sound choices stay on this phone. Orders, bills and menu live on your restaurant server account.',
      ),
      (
        'Guest data',
        'Guests order without an account. The restaurant sees table, items and payment status — guest phone numbers are not collected by this app.',
      ),
      (
        'Payments',
        'UPI money goes directly to the restaurant UPI ID set by the owner. TableTurn does not hold customer money.',
      ),
      (
        'Sharing',
        'Bill images and CSV reports leave the phone only when you tap Share and pick an app.',
      ),
    ],
    AppLang.hi: [
      (
        'ऐप क्या रखता है',
        'आपका लॉगिन सेशन, भाषा, थीम और आवाज़ की पसंद इस फ़ोन पर रहती है। ऑर्डर, बिल और मेन्यू आपके रेस्टोरेंट सर्वर अकाउंट पर रहते हैं।',
      ),
      (
        'गेस्ट डेटा',
        'गेस्ट बिना अकाउंट ऑर्डर करता है। रेस्टोरेंट को टेबल, आइटम और भुगतान स्थिति दिखती है — यह ऐप गेस्ट के फ़ोन नंबर नहीं लेता।',
      ),
      (
        'भुगतान',
        'UPI पैसा सीधे मालिक की सेट की UPI ID पर जाता है। TableTurn ग्राहक का पैसा नहीं रखता।',
      ),
      (
        'शेयरिंग',
        'बिल इमेज और CSV रिपोर्ट फ़ोन से तभी जाती है जब आप Share दबाकर ऐप चुनते हैं।',
      ),
    ],
    AppLang.hinglish: [
      (
        'App kya rakhta hai',
        'Tumhara login session, language, theme aur sound choices is phone par rehti hain. Orders, bills aur menu tumhare restaurant server account par rehte hain.',
      ),
      (
        'Guest data',
        'Guest bina account order karta hai. Restaurant ko table, items aur payment status dikhta hai — ye app guest ke phone number nahi leta.',
      ),
      (
        'Payments',
        'UPI paisa seedha malik ki set ki UPI ID par jata hai. TableTurn customer ka paisa nahi rakhta.',
      ),
      (
        'Sharing',
        'Bill image aur CSV report phone se tabhi jati hai jab tum Share dabake app chunte ho.',
      ),
    ],
  },
  'terms': {
    AppLang.en: [
      (
        'Use',
        'TableTurn is a staff tool for restaurants using the TableTurn service. Login details are personal — do not share your password.',
      ),
      (
        'Bills and tax',
        'GST rate and GSTIN are set by the owner. The restaurant is responsible for correct tax settings and filings.',
      ),
      (
        'Subscription',
        'Plan amount and renewal are set by TableTurn. Expiry shows a warning; ordering is not blocked by the app.',
      ),
      (
        'Availability',
        'The app needs internet. If the server is down, orders cannot sync until it is back.',
      ),
    ],
    AppLang.hi: [
      (
        'उपयोग',
        'TableTurn सेवा इस्तेमाल करने वाले रेस्टोरेंट के लिए स्टाफ़ टूल है। लॉगिन निजी है — पासवर्ड साझा न करें।',
      ),
      (
        'बिल और टैक्स',
        'GST दर और GSTIN मालिक सेट करता है। सही टैक्स सेटिंग और फाइलिंग की ज़िम्मेदारी रेस्टोरेंट की है।',
      ),
      (
        'सब्सक्रिप्शन',
        'प्लान रकम और रिन्यूअल TableTurn तय करता है। समाप्ति पर चेतावनी दिखती है; ऐप ऑर्डर नहीं रोकता।',
      ),
      (
        'उपलब्धता',
        'ऐप को इंटरनेट चाहिए। सर्वर बंद हो तो वापस आने तक ऑर्डर sync नहीं होंगे।',
      ),
    ],
    AppLang.hinglish: [
      (
        'Use',
        'TableTurn service use karne wale restaurants ke liye staff tool hai. Login personal hai — password share mat karo.',
      ),
      (
        'Bills aur tax',
        'GST rate aur GSTIN malik set karta hai. Sahi tax settings aur filing ki zimmedari restaurant ki hai.',
      ),
      (
        'Subscription',
        'Plan amount aur renewal TableTurn set karta hai. Expiry par warning dikhti hai; app order nahi rokta.',
      ),
      (
        'Availability',
        'App ko internet chahiye. Server down ho to wapas aane tak orders sync nahi honge.',
      ),
    ],
  },
  'about': {
    AppLang.en: [
      (
        'What is TableTurn?',
        'QR ordering for restaurants: guests scan, kitchen cooks, staff bills — with live tables, payment claims, reports and branded receipts.',
      ),
      (
        'This version',
        'v1.3.0 adds the owner dashboard, reports with CSV, dark theme and accent colours, receipt print animation with sound, reprint reasons with print limits, and branding/UPI/printing settings.',
      ),
    ],
    AppLang.hi: [
      (
        'TableTurn क्या है?',
        'रेस्टोरेंट के लिए QR ऑर्डरिंग: गेस्ट स्कैन करता है, किचन बनाता है, स्टाफ़ बिल करता है — लाइव टेबल, भुगतान दावे, रिपोर्ट और ब्रांडेड रसीद के साथ।',
      ),
      (
        'यह वर्ज़न',
        'v1.3.0 में मालिक डैशबोर्ड, CSV रिपोर्ट, डार्क थीम और रंग, आवाज़ के साथ रसीद प्रिंट एनिमेशन, प्रिंट सीमा के साथ reprint कारण, और ब्रांडिंग/UPI/प्रिंटिंग सेटिंग आई हैं।',
      ),
    ],
    AppLang.hinglish: [
      (
        'TableTurn kya hai?',
        'Restaurants ke liye QR ordering: guest scan karta hai, kitchen banata hai, staff bill karta hai — live tables, payment claims, reports aur branded receipts ke saath.',
      ),
      (
        'Ye version',
        'v1.3.0 me malik dashboard, CSV reports, dark theme aur accent colours, sound ke saath receipt print animation, print limit ke saath reprint reasons, aur branding/UPI/printing settings aayi hain.',
      ),
    ],
  },
};
