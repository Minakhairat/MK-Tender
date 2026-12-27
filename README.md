# MK Tender — مصمم ومحلل ملصقات BarTender (.btw)

برنامج ويب احترافي لتصميم وتعديل ملصقات الباركود وفحص وتحرير ملفات **BarTender (`.btw`)** مباشرة من المتصفح، مع دعم تعديل النصوص العربية والإنجليزية والباركود ورموز QR والتصدير والطباعة بدقة احترافية.

> جميع الحقوق محفوظة للمهندس **مينا خيرت** — موبايل: `01200224513`

---

## المميزات الرئيسية

- فتح ومعاينة ملفات BarTender (`.btw`) مباشرة في المتصفح بدون الحاجة لسيرفر خارجي.
- تعديل مباشر على التصميم (نصوص عربية وإنجليزية، باركود 1D، ورموز QR Code) مع الحفاظ على الخطوط والتنسيق الأصلي.
- استوديو طباعة وتصدير بدقة عالية (`.btw` / `.btxml` / `PNG 300 DPI` / `SVG`).
- يعمل بالكامل من المتصفح (Static Web App) ومجهز للنشر الفوري على **GitHub Pages**.

---

## طريقة النشر على الإنترنت عبر GitHub Pages

المشروع مُهيّأ بالفعل بملف نشر تلقائي (`.github/workflows/deploy.yml`) ومسارات نسبية (`base: './'`) متوافقة مع GitHub Pages:

1. **إنشاء مستودع (Repository) على GitHub:**
   - افتح [github.com/new](https://github.com/new) وأنشئ مستودعاً جديداً (Public) مثل `mk-tender`.

2. **رفع ملفات المشروع إلى المستودع:**
   - يمكنك رفع الملفات مباشرة أو عبر Git من جهازك:
     ```bash
     git init
     git add .
     git commit -m "Initial commit - MK Tender"
     git branch -M main
     git remote add origin https://github.com/<USERNAME>/<REPO_NAME>.git
     git push -u origin main
     ```

3. **تفعيل GitHub Pages:**
   - من داخل المستودع على GitHub افتح: **Settings → Pages**.
   - تحت **Build and deployment → Source** اختر **GitHub Actions**.
   - سينطلق النشر تلقائياً (أو يمكنك تشغيله يدوياً من تبويب **Actions → Deploy MK Tender to GitHub Pages → Run workflow**).
   - بعد دقيقة واحدة سيعمل الموقع مباشرة على الرابط:
     `https://<USERNAME>.github.io/<REPO_NAME>/`

---

## التشغيل والتطوير المحلي (Local Development)

```bash
npm install
npm run dev
```

لإنشاء نسخة الإنتاج (Production Build):

```bash
npm run build
npm run preview
```
