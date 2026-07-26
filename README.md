# Messenger কাস্টমার সাপোর্ট + অর্ডার বট — সেটআপ গাইড

## এই বট যা করে
- **স্বাগত মেসেজ** + মেনু (Get Started)
- **কাস্টমার সাপোর্ট**: FAQ (ডেলিভারি, পেমেন্ট, রিটার্ন) + লাইভ এজেন্ট হ্যান্ডঅফ
- **অর্ডার নেওয়া**: প্রোডাক্ট বাছাই → পরিমাণ → নাম/ফোন/ঠিকানা → কনফার্মেশন

---

## ধাপ ১: Facebook App ও Page তৈরি
1. [developers.facebook.com](https://developers.facebook.com) এ যান → **My Apps → Create App** → "Business" টাইপ সিলেক্ট করুন
2. App-এ **Messenger** প্রোডাক্ট যোগ করুন
3. যে Facebook Page-এ বট বসাবেন সেটা কানেক্ট করে **Page Access Token** জেনারেট করুন — এই টোকেনটা সেভ রাখুন

## ধাপ ২: সার্ভারে কোড হোস্ট করা
এই বটটা যেকোনো Node.js হোস্টিং-এ চলবে (Render, Railway, Heroku, VPS ইত্যাদি)।

```bash
cd messenger-bot
npm install
PAGE_ACCESS_TOKEN="আপনার_টোকেন" VERIFY_TOKEN="নিজের_পছন্দমতো_একটা_টোকেন" npm start
```

লোকাল টেস্টের জন্য `ngrok` দিয়ে সার্ভার পাবলিক URL-এ এক্সপোজ করতে পারেন:
```bash
ngrok http 3000
```

## ধাপ ৩: Webhook কনফিগার করা
1. Facebook App Dashboard → Messenger → Settings → **Webhooks**
2. Callback URL: `https://আপনার-সার্ভার.com/webhook`
3. Verify Token: কোডে যেটা `VERIFY_TOKEN` দিয়েছেন সেটাই বসান
4. Subscribe করুন: `messages`, `messaging_postbacks`

## ধাপ ৪: Get Started বাটন চালু করা
এই API কল একবার করলেই "Get Started" বাটন চালু হয়ে যাবে:
```bash
curl -X POST "https://graph.facebook.com/v19.0/me/messenger_profile?access_token=আপনার_টোকেন" \
  -H "Content-Type: application/json" \
  -d '{"get_started": {"payload": "GET_STARTED"}}'
```

---

## কাস্টমাইজ কীভাবে করবেন
- **প্রোডাক্ট**: `index.js`-এর `PRODUCTS` অ্যারেতে নিজের প্রোডাক্ট/দাম বসান
- **FAQ**: `FAQ` অ্যারেতে কীওয়ার্ড ও উত্তর যোগ করুন
- **অর্ডার সেভ করা**: `confirmOrder()` ফাংশনে `saveOrderToDatabase()` অংশে নিজের ডেটাবেজ (MongoDB/Google Sheets/Airtable) কানেক্ট করুন
- **সেশন স্টোরেজ**: বর্তমানে ইন-মেমরি (`sessions` অবজেক্ট) — প্রোডাকশনে অনেক ইউজার হলে Redis ব্যবহার করা ভালো, কারণ সার্ভার রিস্টার্ট হলে ইন-মেমরি ডেটা মুছে যায়

## বিকল্প: কোড ছাড়া (No-code) সমাধান
কোডিং করতে না চাইলে **ManyChat** বা **Chatfuel** দিয়েও একই রকম ফ্লো (FAQ + অর্ডার ফ্লো) ড্র্যাগ-ড্রপ দিয়ে বানানো যায় — কোনো হোস্টিং লাগে না।
