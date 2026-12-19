import JSZip from "jszip";
import type { Blueprint, ProjectFile } from "@/lib/types";

export async function exportBlueprintZip(blueprint: Blueprint, files: ProjectFile[]) {
  const zip = new JSZip();
  for (const file of files) zip.file(file.path, file.content);
  zip.file("README.md", `# ${blueprint.title}\n\n${blueprint.thesis}\n\n## Local run\n\n\`\`\`sh\nnpm install\nnpm run dev\n\`\`\`\n\n## Review before production\n\nThis starter uses sample workflows. Replace demo data, review domain rules, and add deployment secrets through your local environment before production use.\n`);
  zip.file("ARCHITECTURE.md", `# Architecture\n\n\`\`\`mermaid\nflowchart LR\n  Input --> CoreEngine[Core Engine]\n  CoreEngine --> Policy[Policy checks]\n  Policy --> Result[Verified result]\n\`\`\`\n\n## Core Engine\n${blueprint.corePrimitives.map((item) => `- ${item.name}: ${item.description}`).join("\n")}\n\n## Modular Extensions\n${blueprint.modularExtensions.map((item) => `- ${item.name}: ${item.description}`).join("\n") || "No extensions selected."}\n`);
  zip.file(".env.example", "# Add project-specific environment variables here.\n");
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
