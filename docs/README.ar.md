<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.ar.md"><strong>العربية</strong></a> ·
  <a href="../README.md#international-community">لغات أخرى</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">التنزيلات</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">المشكلات</a> ·
  <a href="#contribute">المساهمة</a>
</p>

**يتيح لك Lingjian كتابة المستندات على جهازك ومراجعة المصادر وتصدير ملفات Word قابلة للتحرير.** ويمكنك ربطه بنموذج الذكاء الاصطناعي الذي تختاره.

ندعوك للانضمام إلينا في تطوير Lingjian. يمكنك تحسين المحرّر أو المساهمة في الترجمة العربية أو إعداد اختبارات باستخدام مستندات تجريبية.

[معاينة الواجهة](#preview) · [البدء السريع](#start) · [متطلبات التشغيل](../package.json) · [المشاركة في التطوير](#contribute)

<a id="preview"></a>

## معاينة الواجهة

![Lingjian · معاينة الواجهة](assets/workspace.png)

<a id="start"></a>

## البدء السريع

ثبّت إصدارًا من Node.js يتوافق مع المتطلبات الواردة في [package.json](../package.json)، ثم نفّذ الأمر التالي في المجلد الرئيسي للمشروع.

```sh
npm run start:browser
```

افتح [المحرّر المحلي](http://127.0.0.1:3210). الواجهة متاحة بالصينية والإنجليزية. لاستخدام الإنجليزية، اختر **English** من قائمة **界面语言** في الشريط الجانبي.

يمكنك الكتابة والتصدير إلى Word دون إعداد نموذج ذكاء اصطناعي. عند استخدام نموذج خارجي، قد يُرسل النص والمصادر المحددة إلى مزوّد الخدمة.

<a id="contribute"></a>

## المشاركة في التطوير

استخدم بيانات وهمية لتوضيح خطوات إعادة إنتاج المشكلة والنتيجة المتوقعة. قبل إرسال التغييرات، شغّل الفحوصات التالية.

```sh
npm run check
npm test
```

[دليل المساهمة](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
