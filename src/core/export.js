// Unidirectional ES module exporter (preserves {{id}} tags, marks GENERATED - DO NOT EDIT).

export function export_world_module(doc)
{
    return [
        "// GENERATED - DO NOT EDIT",
        "// Source: script-editor/data/world.json",
        "",
        `export const world_data = ${JSON.stringify(doc, null, 4)};`,
        "",
        "export default world_data;",
        "",
    ].join("\n");
}
