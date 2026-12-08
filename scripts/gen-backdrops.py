#!/usr/bin/env python3
"""Writes src/chatBackdrops.ts — proper line ASCII, animated frames."""

from __future__ import annotations

import os

FRAMES = 8


def center_block(text: str) -> str:
    lines = [ln.rstrip() for ln in text.strip("\n").splitlines()]
    width = max(len(ln) for ln in lines) if lines else 0
    return "\n".join(ln.center(width) for ln in lines)


def pond_frame(i: int) -> str:
    drift = i % 4
    pad = " " * drift
    fins = ["/\\", "/|", "//", "/\\"][i % 4]
    tails = [
        ">>>)))",
        "~~>)))",
        "==>)))",
        "~=>)))",
        ">>>)))",
        "~~>)))",
        "==>)))",
        "~=>)))",
    ]
    tail = tails[i % len(tails)]
    art = f"""
{pad}
{pad}                           {fins}
{pad}                          / \\
{pad}                         /   \\
{pad}                        /     \\
{pad}           ~~~~~~~~~~~~/       \\____
{pad}           ~~~~~~~~~~~|  @   @      `""---.._
{pad}                        \\     ___         `"-._
{pad}                         `.___"   `.           `"-._
{pad}                                              `"-._{tail}
"""
    return center_block(art)


def space_frame(i: int) -> str:
    dots = [".", "*", "+", "'", ".", "*", ".", "+"][i % 8]
    art = f"""
      {dots}                           {dots}
            {dots}                   {dots}
                  .-""""""""-.
                 /  _.-""-._  \\
                |  /  ____  \\  |
                | |  (o  o)  | |
                 \\  \\ ^^ /  /
                  `. '.::.' .'
                    `-.__.-'
           ___--""~~      ~~""--___
         /""                      ""\\
        /   \\              /   \\   \\
       |  {dots}  \\__________/  {dots}  |
        \\                             /
         `\\___________   ___________/'
                      \\ /
                       V
      {dots}                           {dots}
"""
    return center_block(art)


def garden_frame(i: int) -> str:
    sway = ["", " ", "  ", " ", "", " ", "  ", " "][i % 8]
    art = f"""
{sway}                        _,--._
{sway}                     ,-'      `-.
{sway}                    /   _..._     \\
{sway}                   |  ,'     `.    |
{sway}                   | {{  }}  |  {{  }}   |
{sway}                   |  `.   ,'     |
{sway}                    \\   `-'      /
{sway}                     `.       ,'
{sway}                       `-. ,-'
{sway}                         | |
{sway}                         | |
{sway}                         | |
{sway}                        /   \\
{sway}                       |     |
{sway}                       |     |
{sway}                        \\___/
{sway}                       [___]
"""
    return center_block(art)


SCENES = {
    "space": ("Space", "Ringed planet", space_frame),
    "pond": ("Pond", "Koi", pond_frame),
    "garden": ("Garden", "Garden bloom", garden_frame),
}


def esc_ts(s: str) -> str:
    return s.replace("\\", "\\\\").replace("`", "\\`")


def write_ts(path: str) -> None:
    lines = [
        'import type { BackdropId } from "./settingsAppearance";',
        "",
        "export type BackdropDef = {",
        "  id: BackdropId;",
        "  label: string;",
        "  description: string;",
        "  art: string;",
        "  frames: readonly string[];",
        "};",
        "",
        "export const CHAT_BACKDROP_FPS = 6;",
        "",
        "export const CHAT_BACKDROPS: BackdropDef[] = [",
    ]
    for id_ in ("space", "pond", "garden"):
        label, desc, fn = SCENES[id_]
        frames = [esc_ts(fn(i)) for i in range(FRAMES)]
        lines += [
            "  {",
            f'    id: "{id_}",',
            f'    label: "{label}",',
            f'    description: "{desc}",',
            f"    art: `{frames[0]}`,",
            "    frames: [",
        ]
        for frame in frames:
            lines.append(f"      `{frame}`,")
        lines.extend(["    ],", "  },"])
    lines += [
        "];",
        "",
        "export function getBackdrop(id: BackdropId): BackdropDef {",
        "  return CHAT_BACKDROPS.find((b) => b.id === id) ?? CHAT_BACKDROPS[0];",
        "}",
        "",
    ]
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    write_ts(os.path.join(root, "src", "chatBackdrops.ts"))
    print(f"wrote chatBackdrops.ts ({FRAMES} line-ASCII frames × 3)")