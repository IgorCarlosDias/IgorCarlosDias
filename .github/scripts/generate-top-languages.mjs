import fs from "node:fs";
import path from "node:path";

const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const OUTPUT_PATH = path.resolve("assets/top-languages.svg");

if (!TOKEN) {
  console.error("Missing GH_TOKEN or GITHUB_TOKEN environment variable.");
  process.exit(1);
}

const BAR_COLORS = ["#38bdf8", "#8b5cf6", "#f97316", "#eab308", "#3b82f6"];
const DEFAULT_LANG_COLOR = "#94a3b8";

async function fetchLanguages() {
  const query = `
    query ($after: String) {
      viewer {
        repositories(
          first: 100
          after: $after
          ownerAffiliations: OWNER
          isFork: false
        ) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
      }
    }
  `;

  const totals = new Map();
  let hasNextPage = true;
  let after = null;

  while (hasNextPage) {
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": "top-languages-generator",
      },
      body: JSON.stringify({ query, variables: { after } }),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`GitHub GraphQL error ${res.status}: ${text}`);
    }

    const json = await res.json();
    if (json.errors) {
      throw new Error(`GraphQL errors: ${JSON.stringify(json.errors)}`);
    }

    const repos = json.data.viewer.repositories;
    for (const repo of repos.nodes) {
      for (const edge of repo.languages.edges) {
        const name = edge.node.name;
        const color = edge.node.color || DEFAULT_LANG_COLOR;
        const prev = totals.get(name) || { name, color, size: 0 };
        prev.size += edge.size;
        totals.set(name, prev);
      }
    }

    hasNextPage = repos.pageInfo.hasNextPage;
    after = repos.pageInfo.endCursor;
  }

  return Array.from(totals.values())
    .sort((a, b) => b.size - a.size)
    .slice(0, 5);
}

function escapeXml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function buildSvg(langs) {
  const totalSize = langs.reduce((sum, l) => sum + l.size, 0) || 1;
  const items = langs.map((l, idx) => ({
    ...l,
    pct: (l.size / totalSize) * 100,
    barColor: BAR_COLORS[idx % BAR_COLORS.length],
  }));

  let currentX = 28;
  const totalBarWidth = 744;
  const overviewSegments = items
    .map((item, idx) => {
      const w =
        idx === items.length - 1
          ? Math.max(0, 28 + totalBarWidth - currentX)
          : (item.pct / 100) * totalBarWidth;
      const rect = `    <rect x="${currentX.toFixed(2)}" y="64" width="${w.toFixed(2)}" height="12" fill="${item.color}"/>`;
      currentX += w;
      return rect;
    })
    .join("\n");

  const rows = items
    .map((item, idx) => {
      const i = idx + 1;
      const cy = 108 + idx * 34;
      const textY = cy + 4;
      const barY = cy - 6;
      const barW = ((item.pct / 100) * 540).toFixed(2);
      const pctText = `${item.pct.toFixed(2)}%`;
      const strokeAttr =
        idx === 0 ? ` stroke="#38bdf8" stroke-width="1.2"` : "";

      return `  <!-- ${escapeXml(item.name)}: ${pctText} -->
  <g class="row-${i}">
    <circle cx="34" cy="${cy}" r="5" fill="${item.color}"${strokeAttr} class="dot-pulse"/>
    <text x="48" y="${textY}" class="lang-name">${escapeXml(item.name)}</text>
    <rect x="150" y="${barY}" width="540" height="10" rx="5" fill="#1e293b"/>
    <rect x="150" y="${barY}" width="${barW}" height="10" rx="5" fill="${item.barColor}" class="bar-anim bar-${i}"/>
    <text x="772" y="${textY}" text-anchor="end" class="lang-pct">${pctText}</text>
  </g>`;
    })
    .join("\n\n");

  return `<svg width="800" height="285" viewBox="0 0 800 285" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="800" y2="285" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0b1120"/>
      <stop offset="100%" stop-color="#08090e"/>
    </linearGradient>
    <linearGradient id="borderGrad" x1="0" y1="0" x2="800" y2="285" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.4"/>
      <stop offset="50%" stop-color="#1e293b" stop-opacity="0.8"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.25"/>
    </linearGradient>
    <clipPath id="barClip">
      <rect x="28" y="64" width="744" height="12" rx="6"/>
    </clipPath>
  </defs>

  <style>
    .title { font: 600 18px 'Segoe UI', Ubuntu, Sans-Serif; fill: #f8fafc; }
    .subtitle { font: 400 12px 'Segoe UI', Ubuntu, Sans-Serif; fill: #94a3b8; }
    .lang-name { font: 600 13px 'Segoe UI', Ubuntu, Sans-Serif; fill: #e2e8f0; }
    .lang-pct { font: 600 13px 'Segoe UI', Ubuntu, Sans-Serif; fill: #38bdf8; }

    @keyframes growBar {
      0% { transform: scaleX(0); }
      100% { transform: scaleX(1); }
    }

    @keyframes fadeIn {
      0% { opacity: 0; transform: translateY(4px); }
      100% { opacity: 1; transform: translateY(0); }
    }

    @keyframes pulseGlow {
      0%, 100% { opacity: 0.85; }
      50% { opacity: 1; }
    }

    .bar-anim {
      transform-box: fill-box;
      transform-origin: left center;
      animation: growBar 1.2s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .row-1 { animation: fadeIn 0.5s ease-out 0.1s both; }
    .row-2 { animation: fadeIn 0.5s ease-out 0.2s both; }
    .row-3 { animation: fadeIn 0.5s ease-out 0.3s both; }
    .row-4 { animation: fadeIn 0.5s ease-out 0.4s both; }
    .row-5 { animation: fadeIn 0.5s ease-out 0.5s both; }

    .bar-1 { animation-delay: 0.15s; }
    .bar-2 { animation-delay: 0.25s; }
    .bar-3 { animation-delay: 0.35s; }
    .bar-4 { animation-delay: 0.45s; }
    .bar-5 { animation-delay: 0.55s; }

    .dot-pulse { animation: pulseGlow 2.5s ease-in-out infinite; }
  </style>

  <!-- Card Background -->
  <rect x="1" y="1" width="798" height="283" rx="12" fill="url(#bgGrad)" stroke="url(#borderGrad)" stroke-width="1.5"/>

  <!-- Header -->
  <text x="28" y="36" class="title">📊 Linguagens Mais Usadas</text>
  <text x="772" y="36" text-anchor="end" class="subtitle">Repositórios Públicos &amp; Privados • GitHub</text>

  <!-- Segmented Overview Bar -->
  <rect x="28" y="64" width="744" height="12" rx="6" fill="#1e293b"/>
  <g clip-path="url(#barClip)" class="bar-anim">
${overviewSegments}
  </g>

${rows}
</svg>
`;
}

const langs = await fetchLanguages();
const svg = buildSvg(langs);
fs.writeFileSync(OUTPUT_PATH, svg, "utf8");
console.log(`Updated ${OUTPUT_PATH} with ${langs.length} languages.`);
