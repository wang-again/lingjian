import {createDocx,zip} from './docx.mjs';
import {generatedPdf} from './docx-preview.mjs';
import {UserError} from './providers.mjs';

const xml=body=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+body;
const ns='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const str=value=>String(value??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

// Inline strings preserve original numbers, leading zeroes and text resembling formulas.
export function evidenceWorkbook(claims) {
  const rows=[['正文','核对状态','来源','位置','原文片段','备注'],...claims.map(c=>[c.text,c.status,c.source?.name,c.source?.location,c.source?.quote,c.note])];
  const sheet='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return zip({
    '[Content_Types].xml':xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    '_rels/.rels':xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="'+ns+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml':xml('<workbook xmlns="'+sheet+'" xmlns:r="'+ns+'"><sheets><sheet name="引用依据" sheetId="1" r:id="r1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels':xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="'+ns+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/worksheets/sheet1.xml':xml('<worksheet xmlns="'+sheet+'"><cols><col min="1" max="6" width="35" customWidth="1"/></cols><sheetData>'+
      rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((value,j)=>'<c r="'+String.fromCharCode(65+j)+(i+1)+'" t="inlineStr"><is><t xml:space="preserve">'+str(value)+'</t></is></c>').join('')+'</row>').join('')+
      '</sheetData></worksheet>')
  });
}

export async function deliveryBundle({doc,word,parts,ledger,report,office,signal}) {
  if (!Array.isArray(parts) || !parts.length || parts.some(p=>!['word','pdf','ledger','changes','report','reportPdf','pending'].includes(p))) throw new UserError('请勾选要交付的文件。');
  const files={};
  if (parts.includes('word')) files['01_正文.docx']=word;
  if (parts.includes('pdf')) files['02_正文.pdf']=await generatedPdf(office,word,signal);
  if (parts.includes('ledger')) files['03_引用依据.xlsx']=evidenceWorkbook(ledger.claims);
  if (parts.includes('changes')) {
    const changes=[...(doc.history||[]).map(item=>({text:item.at+' · '+item.label})),
      ...[doc.review,...(doc.reviewArchive || [])].filter(Boolean).flatMap(row=>[
        {type:'heading',level:1,text:row.summary}, ...row.changes.map(c=>({text:(c.status||'待处理')+' · '+c.chapter+'\n'+c.before+' → '+c.after+'\n'+c.reason}))
      ])];
    files['04_修改记录.docx']=createDocx('修改记录',changes.length?changes:[{text:'没有可导出的记录。'}]);
  }
  if (parts.includes('report') || parts.includes('reportPdf')) {
    const check=createDocx('交付检查 · '+doc.title,[{text:report.gradeLabel+' · '+report.score+'/100'},{text:report.scope},
      ...report.issues.map(i=>({text:[i.severityLabel,i.title,i.location,i.detail,i.suggestion].filter(Boolean).join(' · ')}))]);
    if (parts.includes('report')) files['05_交付检查.docx']=check;
    if (parts.includes('reportPdf')) files['05_交付检查.pdf']=await generatedPdf(office,check,signal);
  }
  if (parts.includes('pending')) files['06_待确认事项.md']=['# 待确认事项',report.summary,
    ...report.issues.filter(i=>!i.confirmed).map(i=>'- '+[i.title,i.location,i.detail].filter(Boolean).join(' · ')),
    ...(doc.annotations||[]).filter(a=>!a.resolved).map(a=>'- 批注 · '+a.note)].join('\n\n');
  return zip(files);
}
