<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.hi.md"><strong>हिन्दी</strong></a> ·
  <a href="../README.md#international-community">अन्य भाषाएँ</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">डाउनलोड</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">समस्याएँ</a> ·
  <a href="#contribute">योगदान दें</a>
</p>

**Lingjian में आप अपने कंप्यूटर पर दस्तावेज़ लिख सकते हैं, स्रोतों की जाँच कर सकते हैं और संपादन योग्य Word फ़ाइलें बना सकते हैं।** एआई सुविधाओं के लिए आप अपनी पसंद का मॉडल जोड़ सकते हैं।

आइए, हम मिलकर Lingjian को बेहतर बनाएँ। आप संपादक में सुधार कर सकते हैं, हिन्दी अनुवाद में मदद कर सकते हैं या नमूना दस्तावेज़ों के साथ परीक्षण कर सकते हैं।

[संपादक की झलक](#preview) · [शुरुआत करें](#start) · [ज़रूरी सॉफ़्टवेयर](../package.json) · [विकास में शामिल हों](#contribute)

<a id="preview"></a>

## संपादक की झलक

![Lingjian · संपादक की झलक](assets/workspace.png)

<a id="start"></a>

## शुरुआत करें

[package.json](../package.json) में दी गई शर्तों के अनुसार Node.js का संस्करण इंस्टॉल करें। प्रोजेक्ट के मुख्य फ़ोल्डर में यह कमांड चलाएँ।

```sh
npm run start:browser
```

[स्थानीय संपादक](http://127.0.0.1:3210) खोलें। इंटरफ़ेस चीनी और अंग्रेज़ी में उपलब्ध है। अंग्रेज़ी के लिए साइडबार में **界面语言** के तहत **English** चुनें।

आप एआई सेट किए बिना भी लिख सकते हैं और Word फ़ाइलें बना सकते हैं। बाहरी मॉडल का उपयोग करने पर आपका पाठ और चुने हुए स्रोत सेवा प्रदाता को भेजे जा सकते हैं।

<a id="contribute"></a>

## विकास में शामिल हों

काल्पनिक डेटा की मदद से बताएँ कि समस्या कैसे दोहराई जा सकती है और आपको किस नतीजे की उम्मीद थी। बदलाव भेजने से पहले ये जाँच चलाएँ।

```sh
npm run check
npm test
```

[योगदान मार्गदर्शिका](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
