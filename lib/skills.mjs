import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { officeToolDirectory } from './runtime.mjs';
import { UserError } from './providers.mjs';

const readers = ['ocr_document', 'search_sources', 'read_docx', 'read_xlsx', 'read_pptx', 'read_file', 'pdf_info', 'pdf_extract_text', 'file_info', 'read_image'];
const specialistSkills = [
  { id:'software-design', title:'软件设计说明书', pattern:/软件设计说明书|software design specification/i },
  { id:'operation-manual', title:'软件操作手册', pattern:/操作手册|使用手册|user manual/i },
  { id:'requirements-analysis', title:'需求分析', pattern:/需求分析|需求说明书|requirements analysis/i },
  { id:'bid-response', title:'招投标响应', pattern:/招投标响应|投标响应|招标响应|bid response/i },
  { id:'project-acceptance', title:'项目验收', pattern:/项目验收|验收报告|acceptance report/i },
  { id:'policy-review', title:'制度审查', pattern:/制度审查|制度审核|policy review/i },
  { id:'document-rollup', title:'多文档汇总', pattern:/多文档汇总|汇总多份|合并月报|合并周报|consolidate reports/i },
  { id:'diagram-planning', title:'图表规划', pattern:/图表规划|图表设计|diagram plan/i },
];
const definitions = [
  ...specialistSkills.map(({id,title})=>({id,title,surfaces:['writing','office'],tools:[...readers,'write_docx','check_docx'],guides:['write_docx']})),
  { id: 'document-editing', title: '现有文件精确修改', surfaces: ['office'], tools: [...readers, 'inspect_document', 'preview_document_edits', 'edit_document', 'check_docx', 'pdf_render_pages'], guides: [] },
  { id: 'source-synthesis', title: '资料归纳', surfaces: ['writing', 'office'], tools: [...readers, 'write_docx', 'check_docx'], guides: ['read_docx', 'read_xlsx', 'write_docx'] },
  { id: 'report-writing', title: '报告撰写', surfaces: ['writing', 'office'], tools: [...readers, 'write_docx', 'edit_docx', 'check_docx'], guides: ['write_docx', 'edit_docx'] },
  { id: 'docx-delivery', title: 'DOCX 交付检查', surfaces: ['office'], tools: ['check_docx', 'read_docx', 'file_info'], guides: [] },
  { id: 'cross-file-consistency', title: '跨文件口径核对', surfaces: ['comparison'], tools: ['search_sources'], guides: [] }
];

// Only maintained project skills are loaded. Requests cannot supply file paths.
const skills = await Promise.all(definitions.map(async definition => {
  const source = await readFile(new URL(`../skills/${definition.id}/SKILL.md`, import.meta.url), 'utf8');
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source);
  const name = /^name: (.+)$/m.exec(header?.[1] || '')?.[1].trim();
  const description = /^description: (.+)$/m.exec(header?.[1] || '')?.[1].trim();
  if (name !== definition.id || !description) throw new Error(`技能定义不正确：${definition.id}`);
  return { ...definition, description, instructions: source.slice(header[0].length).trim() };
}));

export const skillCatalog = skills.map(({ id, title, description, surfaces }) => ({ id, title, description, surfaces }));

export function selectSkill(selection = 'auto', { surface, prompt = '', mode = '', title = '', files = [] } = {}) {
  if (selection === 'none') return null;
  if (selection === 'auto') {
    if (surface === 'writing' && ['rewrite', 'review'].includes(mode)) return null;
    const specialist=specialistSkills.find(item=>item.pattern.test(prompt+' '+title));
    if (specialist && ['writing','office'].includes(surface)) selection=specialist.id;
    else if (surface === 'office' && files.some(file => /\.docx$/i.test(file.id)) && /检查|验收|校验|check|inspect/i.test(prompt) && !/生成|创建|撰写|另存|修改|润色|generate|create|write/i.test(prompt)) selection = 'docx-delivery';
    else if (/归纳|摘要|汇总|提炼|总结资料|整理资料|summari[sz]e|synthesis/i.test(prompt)) selection = 'source-synthesis';
    else if (/报告|方案|策划|计划书|report|proposal/i.test(prompt + ' ' + title) || (surface === 'office' && /(?:生成|创建|撰写|写一|generate|create|write).*(?:Word|DOCX)/i.test(prompt))) selection = 'report-writing';
    else return null;
  }
  const skill = skills.find(item => item.id === selection && item.surfaces.includes(surface));
  if (!skill) throw new UserError('该技能不可用于当前任务，请重新选择。');
  return skill;
}

export async function skillInstructions(skill, { office = false } = {}) {
  if (!skill) return '';
  let content = `任务技能：${skill.title}\n${skill.instructions}`;
  if (office) {
    for (const name of skill.guides) {
      try {
        const guide = await readFile(join(officeToolDirectory(), 'prompts', `${name}.md`), 'utf8');
        content += `\n\n工具使用指南（本项目路径统一用文件库相对 ID）：\n${guide}`;
      } catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
    }
  }
  return content;
}
