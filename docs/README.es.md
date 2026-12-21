<p align="center">
  <a href="../README.md">中文</a> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ru.md">Русский</a> ·
  <a href="README.es.md"><strong>Español</strong></a> ·
  <a href="../README.md#international-community">Más idiomas</a> ·
  <a href="https://github.com/wang-again/lingjian/releases">Descargas</a> ·
  <a href="https://github.com/wang-again/lingjian/issues">Incidencias</a> ·
  <a href="#contribute">Colaborar</a>
</p>

**Lingjian es un espacio de trabajo local para redactar documentos, consultar las fuentes y exportar archivos de Word editables.** Puedes conectar tu propio modelo de IA.

Nos encantaría que te sumaras al desarrollo. Puedes mejorar el editor, traducir la interfaz o aportar un caso de prueba con datos ficticios.

[Vista previa](#preview) · [Primeros pasos](#start) · [Requisitos](../package.json) · [Cómo colaborar](#contribute)

<a id="preview"></a>

## Vista previa

![Lingjian · Vista previa](assets/workspace.png)

<a id="start"></a>

## Primeros pasos

Instala una versión de Node.js compatible con [package.json](../package.json) y ejecuta este comando desde la carpeta raíz del proyecto.

```sh
npm run start:browser
```

Abre el [editor local](http://127.0.0.1:3210). La interfaz está disponible en chino y en inglés. Para usarla en inglés, selecciona **English** en **界面语言** en la barra lateral.

Puedes escribir y exportar archivos de Word sin configurar la IA. Si conectas un modelo externo, el proveedor puede recibir el texto y las fuentes que selecciones.

<a id="contribute"></a>

## Cómo colaborar

Usa datos ficticios para describir los pasos y el resultado esperado. Antes de enviar cambios, ejecuta estas comprobaciones.

```sh
npm run check
npm test
```

[Guía de contribución](../CONTRIBUTING.md) · [Issues](https://github.com/wang-again/lingjian/issues) · [Pull requests](https://github.com/wang-again/lingjian/pulls) · [MIT](../LICENSE)
