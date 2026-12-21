<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.pt.md"><strong>Português</strong></a> ·
  <a href="../README.md#international-community">Mais idiomas</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">Downloads</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">Issues</a> ·
  <a href="#contribute">Contribuir</a>
</p>

**O Lingjian é um espaço de trabalho local para redigir documentos, conferir fontes e exportar arquivos editáveis do Word.** Você pode conectar o modelo de IA de sua preferência.

Queremos desenvolver o Lingjian com você! Ajude a melhorar o editor, revisar traduções ou criar testes com documentos de exemplo.

[Prévia](#preview) · [Primeiros passos](#start) · [Requisitos](../package.json) · [Como contribuir](#contribute)

<a id="preview"></a>

## Prévia

![Lingjian · Prévia](assets/workspace.png)

<a id="start"></a>

## Primeiros passos

Instale uma versão do Node.js compatível com o [package.json](../package.json) e execute este comando na pasta raiz do projeto.

```sh
npm run start:browser
```

Abra o [editor local](http://127.0.0.1:3210). A interface está disponível em chinês e inglês. Para usar o inglês, escolha **English** em **界面语言** na barra lateral.

Você pode escrever e exportar para o Word sem configurar a IA. Se usar um modelo externo, o provedor poderá receber o texto e as fontes selecionadas.

<a id="contribute"></a>

## Como contribuir

Use dados fictícios para descrever como reproduzir o problema e qual resultado você esperava. Antes de enviar alterações, execute as verificações abaixo.

```sh
npm run check
npm test
```

[Guia de contribuição](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
