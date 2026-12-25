import { execFileSync } from "node:child_process";

const REPO = "https://github.com/ByMykel/steam-game-files";
const COMMIT = /^(\w+)(?:\([^)]*\))?(!)?: (.+)$/;

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

const tag = process.argv[2];
if (!tag) throw new Error("Usage: node scripts/release-notes.ts <tag>");

const previous = git("describe", "--tags", "--abbrev=0", `${tag}^`);
const changes: string[] = [];

for (const subject of git("log", "--reverse", "--format=%s", `${previous}..${tag}`).split("\n")) {
    const [, type = "", breaking, text] = COMMIT.exec(subject) ?? [];
    if (!text || !(breaking || ["feat", "fix", "perf"].includes(type))) continue;
    changes.push(
        `- ${breaking ? "**Breaking:** " : ""}${text.charAt(0).toUpperCase()}${text.slice(1)}`,
    );
}
if (!changes.length) changes.push("- Small internal changes");

console.log(`## What's changed

${changes.join("\n")}

**Full changelog**: [${previous}...${tag}](${REPO}/compare/${previous}...${tag})`);
