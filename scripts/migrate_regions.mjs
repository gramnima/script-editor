// One-time v2 migration. These source areas have a single documented outbound crossing.
const INTERIOR = new Set(["平原", "森林", "主要道路A", "主要道路B", "峭壁", "大河"]);

export function migrate_regions(old)
{
    if (!Array.isArray(old.places) || "regions" in old)
    {
        throw new Error("Expected v2 places");
    }
    const doc = JSON.parse(JSON.stringify(old).replace(/\{\{\s*place\s*:/g, "{{region:"));
    for (const entry of [...doc.chars, ...doc.scenes])
    {
        if ("region" in entry)
        {
            throw new Error("Conflicting region field");
        }
        entry.region = entry.place;
        delete entry.place;
    }
    doc.regions = doc.places.map(area =>
    {
        const exits = doc.routes.filter(r => r.from === area.id);
        const split = INTERIOR.has(area.id) && exits.length === 1;
        const traversal = split ? exits[0].dist : "0";
        if (split)
        {
            exits[0].dist = "0";
        }
        return { ...area, traversal };
    });
    delete doc.places;
    return doc;
}
