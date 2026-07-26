/**
 * Facebook Messenger Bot — কাস্টমার সাপোর্ট + অর্ডার অটোমেশন
 * ==============================================================
 * এই বটে যা যা আছে:
 *  1) স্বাগত মেসেজ + মেনু (Get Started বাটন)
 *  2) কাস্টমার সাপোর্ট (FAQ + লাইভ এজেন্টের কাছে হ্যান্ডঅফ)
 *  3) অর্ডার নেওয়ার ফ্লো (প্রোডাক্ট সিলেকশন → কোয়ান্টিটি → ডেলিভারি তথ্য → কনফার্মেশন)
 *  4) ইন-মেমরি ইউজার সেশন (প্রোডাকশনে DB দিয়ে রিপ্লেস করুন — যেমন MongoDB/Redis)
 *
 * সেটআপ নির্দেশনা ফাইলের একদম নিচে আছে।
 */

const express = require("express");
const axios = require("axios");
const app = express();
app.use(express.json());

// ---------- কনফিগারেশন (এনভায়রনমেন্ট ভ্যারিয়েবল থেকে) ----------
const PAGE_ACCESS_TOKEN = process.env.PAGE_ACCESS_TOKEN; // Facebook Page Access Token
const VERIFY_TOKEN = process.env.VERIFY_TOKEN || "amar_gopon_token"; // Webhook Verify করার জন্য নিজের একটা টোকেন বসান
const GRAPH_API_URL = "https://graph.facebook.com/v19.0/me/messages";

// ---------- আপনার প্রোডাক্ট লিস্ট (এখানে নিজের প্রোডাক্ট বসান) ----------
const PRODUCTS = [
  { id: "p1", title: "প্রোডাক্ট ১", price: 500 },
  { id: "p2", title: "প্রোডাক্ট ২", price: 850 },
  { id: "p3", title: "প্রোডাক্ট ৩", price: 1200 },
];

// ---------- সহজ FAQ (কীওয়ার্ড ম্যাচ করে উত্তর দেবে) ----------
const FAQ = [
  { keywords: ["ডেলিভারি", "কতদিন", "delivery"], answer: "ঢাকার ভিতরে ডেলিভারি সময় ১-২ দিন, ঢাকার বাইরে ৩-৫ দিন লাগে।" },
  { keywords: ["পেমেন্ট", "payment", "টাকা"], answer: "আমরা ক্যাশ অন ডেলিভারি, বিকাশ ও নগদ পেমেন্ট গ্রহণ করি।" },
  { keywords: ["রিটার্ন", "ফেরত", "return"], answer: "প্রোডাক্ট হাতে পাওয়ার ৩ দিনের মধ্যে সমস্যা থাকলে রিটার্ন/এক্সচেঞ্জ করা যাবে।" },
];

// ---------- ইউজার সেশন মেমরি (ডেমো — প্রোডাকশনে DB ব্যবহার করুন) ----------
// structure: { [senderId]: { step: "AWAITING_QTY", productId, qty, name, phone, address } }
const sessions = {};

// =================== WEBHOOK VERIFICATION ===================
app.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token === VERIFY_TOKEN) {
    console.log("Webhook verified ✅");
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// =================== WEBHOOK — মেসেজ রিসিভ করা ===================
app.post("/webhook", async (req, res) => {
  const body = req.body;

  if (body.object === "page") {
    for (const entry of body.entry) {
      const webhookEvent = entry.messaging[0];
      const senderId = webhookEvent.sender.id;

      try {
        if (webhookEvent.message) {
          if (webhookEvent.message.quick_reply) {
            await handleQuickReply(senderId, webhookEvent.message.quick_reply.payload);
          } else if (webhookEvent.message.text) {
            await handleMessage(senderId, webhookEvent.message.text);
          }
        } else if (webhookEvent.postback) {
          await handlePostback(senderId, webhookEvent.postback.payload);
        }
      } catch (err) {
        console.error("Error handling event:", err);
      }
    }
    res.status(200).send("EVENT_RECEIVED");
  } else {
    res.sendStatus(404);
  }
});

// =================== মূল লজিক ===================

async function handlePostback(senderId, payload) {
  if (payload === "GET_STARTED") {
    sessions[senderId] = { step: "MENU" };
    await sendText(senderId, "আসসালামু আলাইকুম! আমাদের পেজে স্বাগতম। 😊");
    await sendMainMenu(senderId);
  } else if (payload === "ORDER_NOW") {
    await startOrderFlow(senderId);
  } else if (payload === "SUPPORT") {
    await sendSupportOptions(senderId);
  } else if (payload === "TALK_TO_AGENT") {
    sessions[senderId] = { step: "WAITING_AGENT" };
    await sendText(
      senderId,
      "ঠিক আছে, আমাদের একজন প্রতিনিধি শীঘ্রই আপনার সাথে যোগাযোগ করবেন। এর মধ্যে আপনি চাইলে আপনার সমস্যাটি লিখে জানাতে পারেন।"
    );
    // এখানে চাইলে একটা নোটিফিকেশন আপনার সাপোর্ট টিমের কাছে (ইমেইল/স্ল্যাক) পাঠানোর কোড যোগ করতে পারেন
  } else if (payload.startsWith("BUY_")) {
    const productId = payload.replace("BUY_", "");
    await selectProduct(senderId, productId);
  }
}

async function handleQuickReply(senderId, payload) {
  return handlePostback(senderId, payload);
}

async function handleMessage(senderId, text) {
  const session = sessions[senderId] || { step: "MENU" };
  const lower = text.toLowerCase();

  // ধাপ-ভিত্তিক অর্ডার ফ্লো চলাকালীন
  if (session.step === "AWAITING_QTY") {
    const qty = parseInt(text.replace(/\D/g, ""), 10);
    if (!qty || qty <= 0) {
      return sendText(senderId, "দুঃখিত, একটা সঠিক সংখ্যা লিখুন (যেমন: 2)।");
    }
    session.qty = qty;
    session.step = "AWAITING_NAME";
    sessions[senderId] = session;
    return sendText(senderId, "আপনার নাম লিখুন:");
  }

  if (session.step === "AWAITING_NAME") {
    session.name = text;
    session.step = "AWAITING_PHONE";
    sessions[senderId] = session;
    return sendText(senderId, "আপনার মোবাইল নম্বর লিখুন:");
  }

  if (session.step === "AWAITING_PHONE") {
    session.phone = text;
    session.step = "AWAITING_ADDRESS";
    sessions[senderId] = session;
    return sendText(senderId, "ডেলিভারি ঠিকানা লিখুন:");
  }

  if (session.step === "AWAITING_ADDRESS") {
    session.address = text;
    session.step = "CONFIRM";
    sessions[senderId] = session;
    return confirmOrder(senderId, session);
  }

  // সাধারণ মেসেজ — প্রথমে FAQ চেক করি
  const faqMatch = FAQ.find((f) => f.keywords.some((k) => lower.includes(k)));
  if (faqMatch) {
    await sendText(senderId, faqMatch.answer);
    return sendMainMenu(senderId);
  }

  // কীওয়ার্ড দিয়ে অর্ডার/সাপোর্ট ট্রিগার
  if (lower.includes("অর্ডার") || lower.includes("order")) {
    return startOrderFlow(senderId);
  }
  if (lower.includes("সাহায্য") || lower.includes("help") || lower.includes("সাপোর্ট")) {
    return sendSupportOptions(senderId);
  }

  // ডিফল্ট রেসপন্স
  await sendText(senderId, "দুঃখিত, বুঝতে পারিনি। নিচের অপশন থেকে বেছে নিন:");
  return sendMainMenu(senderId);
}

// ---------- অর্ডার ফ্লো ----------
async function startOrderFlow(senderId) {
  sessions[senderId] = { step: "SELECT_PRODUCT" };
  const elements = PRODUCTS.map((p) => ({
    title: p.title,
    subtitle: `দাম: ৳${p.price}`,
    buttons: [{ type: "postback", title: "অর্ডার করুন", payload: `BUY_${p.id}` }],
  }));

  await sendApiRequest(senderId, {
    attachment: {
      type: "template",
      payload: { template_type: "generic", elements },
    },
  });
}

async function selectProduct(senderId, productId) {
  const product = PRODUCTS.find((p) => p.id === productId);
  if (!product) return sendText(senderId, "প্রোডাক্টটি পাওয়া যায়নি।");

  sessions[senderId] = { step: "AWAITING_QTY", productId, productTitle: product.title, price: product.price };
  await sendText(senderId, `আপনি "${product.title}" সিলেক্ট করেছেন (৳${product.price})। কয়টি নিতে চান? সংখ্যা লিখুন:`);
}

async function confirmOrder(senderId, session) {
  const total = session.price * session.qty;
  const summary =
    `অর্ডার সামারি:\n` +
    `প্রোডাক্ট: ${session.productTitle}\n` +
    `পরিমাণ: ${session.qty}\n` +
    `মোট মূল্য: ৳${total}\n` +
    `নাম: ${session.name}\n` +
    `ফোন: ${session.phone}\n` +
    `ঠিকানা: ${session.address}\n\n` +
    `অর্ডারটি কনফার্ম করবেন?`;

  await sendApiRequest(senderId, {
    text: summary,
    quick_replies: [
      { content_type: "text", title: "✅ কনফার্ম করুন", payload: "ORDER_CONFIRM" },
      { content_type: "text", title: "❌ বাতিল করুন", payload: "ORDER_CANCEL" },
    ],
  });

  // এখানে চাইলে অর্ডারটি নিজের ডেটাবেজে / গুগল শিটে / স্ল্যাকে সেভ করার কোড যোগ করুন
  // await saveOrderToDatabase(senderId, session, total);

  sessions[senderId] = { step: "MENU" };
}

// ---------- সাপোর্ট অপশন ----------
async function sendSupportOptions(senderId) {
  await sendApiRequest(senderId, {
    text: "কী বিষয়ে সাহায্য লাগবে?",
    quick_replies: [
      { content_type: "text", title: "ডেলিভারি", payload: "FAQ_DELIVERY" },
      { content_type: "text", title: "পেমেন্ট", payload: "FAQ_PAYMENT" },
      { content_type: "text", title: "রিটার্ন/ফেরত", payload: "FAQ_RETURN" },
      { content_type: "text", title: "এজেন্টের সাথে কথা বলুন", payload: "TALK_TO_AGENT" },
    ],
  });
}

// ---------- মেইন মেনু ----------
async function sendMainMenu(senderId) {
  await sendApiRequest(senderId, {
    text: "নিচের অপশন থেকে একটি বেছে নিন:",
    quick_replies: [
      { content_type: "text", title: "🛒 অর্ডার করুন", payload: "ORDER_NOW" },
      { content_type: "text", title: "💬 সাপোর্ট", payload: "SUPPORT" },
    ],
  });
}

// =================== Messenger API হেল্পার ফাংশন ===================
async function sendText(senderId, text) {
  return sendApiRequest(senderId, { text });
}

async function sendApiRequest(senderId, message) {
  try {
    await axios.post(
      GRAPH_API_URL,
      { recipient: { id: senderId }, message },
      { params: { access_token: PAGE_ACCESS_TOKEN } }
    );
  } catch (err) {
    console.error("Messenger API error:", err.response?.data || err.message);
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Bot server চলছে পোর্ট ${PORT}-এ`));
