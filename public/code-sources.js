export const codeExtensions = '.js,.mjs,.cjs,.jsx,.ts,.tsx,.py,.java,.cs,.go,.rs,.sql,.json,.yaml,.yml,.toml,.xml,.html,.css,.sh,.ps1,.c,.h,.cpp,.hpp,.rb,.php,.kt,.swift,.vue,.svelte,.proto';
const extensions = new Set(codeExtensions.split(','));

export function isCodeSource(name) {
  return typeof name === 'string' && name.length <= 200 && name === name.trim()
    && !/[\[\]【】#\\/\r\n]/.test(name) && extensions.has(name.slice(name.lastIndexOf('.')).toLowerCase());
}
