<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.ko.md"><strong>한국어</strong></a> ·
  <a href="../README.md#international-community">다른 언어</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">다운로드</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">이슈</a> ·
  <a href="#contribute">개발 참여</a>
</p>

**Lingjian은 내 컴퓨터에서 문서를 작성하고 출처를 확인한 뒤 편집 가능한 Word 파일로 내보낼 수 있는 작업 공간입니다.** 원하는 AI 모델을 연결할 수도 있습니다.

Lingjian을 함께 만들어 가실 분을 기다립니다. 편집기 개선, 한국어 번역, 예제 문서를 활용한 테스트 등 다양한 방식으로 참여해 주세요.

[화면 미리 보기](#preview) · [빠른 시작](#start) · [실행 환경](../package.json) · [개발에 참여하기](#contribute)

<a id="preview"></a>

## 화면 미리 보기

![Lingjian · 화면 미리 보기](assets/workspace.png)

<a id="start"></a>

## 빠른 시작

[package.json](../package.json)에 명시된 조건에 맞는 Node.js를 설치하고 프로젝트 최상위 폴더에서 다음 명령을 실행하세요.

```sh
npm run start:browser
```

[로컬 편집기](http://127.0.0.1:3210)를 여세요. 화면 언어는 중국어와 영어를 지원합니다. 영어로 전환하려면 사이드바의 **界面语言** 메뉴에서 **English**를 선택하세요.

AI를 설정하지 않아도 문서를 작성하고 Word 파일로 내보낼 수 있습니다. 외부 모델을 사용하면 본문과 선택한 자료가 서비스 제공업체에 전송될 수 있습니다.

<a id="contribute"></a>

## 개발에 참여하기

가상 데이터를 사용해 문제를 재현하는 방법과 예상 결과를 설명해 주세요. 변경 사항을 제출하기 전에 다음 명령으로 확인하세요.

```sh
npm run check
npm test
```

[기여 안내](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
