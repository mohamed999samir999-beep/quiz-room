---
title: Quiz Room
emoji: "❓"
colorFrom: teal
colorTo: green
sdk: docker
app_port: 10000
pinned: false
---

# لعبة معلومات عامة - غرف

لعبة أسئلة بالغرف: صاحب الغرفة بيعمل كود، والباقي بيدخلوا بالكود من موبايلاتهم.
محدش بيشوف إجابة حد غير لما كل اللاعبين يجاوبوا، وبعدها بتنكشف الرهانات والإجابات والنقط مع بعض.

## النشر على Render (خطوة واحدة)
1. Render Dashboard → New + → Web Service.
2. اختار **Public Git Repository** والصق: `https://huggingface.co/datasets/mohamed999samir/quiz-room`
3. Runtime: **Docker**. Plan: **Free**. Region: أقرب واحد.
4. Create Web Service. أول build بياخد دقيقتين، وبعدها اللعبة شغالة على `https://<name>.onrender.com`.

مفيش كارت ولا فلوس: الخطة Free بتدي 750 ساعة في الشهر، والسيرفر بينام بعد 15 دقيقة سكون، فأول حد يفتح بعد النوم ممكن يستنى 30-60 ثانية.
