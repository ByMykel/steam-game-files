export default {
    name: "steam-game-files",
    title: "steam-game-files",
    url: "https://bymykel.com/steam-game-files/",
    repo: "https://github.com/ByMykel/steam-game-files",
    assets: ["favicon.svg", "favicon.ico", "apple-touch-icon.png"],
    links: [
        { label: "npm", url: "https://www.npmjs.com/package/steam-game-files", icon: "package" },
        { label: "Privacy", url: "https://bymykel.com/privacy/", icon: "shield", sameTab: true },
    ],
    pager: true,
    llms: true,
    nav: [
        { title: "Start here", pages: ["index", "getting-started", "how-it-works"] },
        { title: "What you can download", pages: ["files", "images"] },
        { title: "More", pages: ["json", "errors", "code"] },
    ],
    footer: 'Not affiliated with Valve. Source on <a href="https://github.com/ByMykel/steam-game-files">GitHub</a>.',
};
