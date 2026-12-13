// 單向匯出 world.json 為遊戲端 ES module（檔頭含 GENERATED - DO NOT EDIT，變數原樣保留）。

export function exportWorldModule(doc) {
  return [
    '// GENERATED - DO NOT EDIT',
    '// Source: script-editor/data/world.json',
    '',
    `export const world_data = ${JSON.stringify(doc, null, 4)};`,
    '',
    'export default world_data;',
    '',
  ].join('\n');
}
