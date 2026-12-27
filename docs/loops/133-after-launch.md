# Loops 133-162: polish after the launch

The owner, on 2026-12-28, the day the game went public: "do 30 loops of polishing and improvement, find gaps or issues, you will do the prompts as well. After each round commit it separately."

Four scouts looked first: a newcomer on a desktop, a player with a phone, an attacker, and one who measured loading and accessibility. Each loop below starts from something one of them saw, or from
what [README.md](README.md) says is still weak.

## Rules for every loop
- One gap, one commit. See it first (a command, a picture or a number), then change it, then see it again the same way.
- `CLAUDE.md` and [00-contract.md](00-contract.md) hold. No change of the simulation without a new `SIM_VERSION`; none of the wire format without a new `PROTOCOL_VERSION`.
- A mistake that a check could have caught gets the check.
- Keep the tone neutral, the words short, the first load small, and 60 frames a second.
- If the gap turns out not to exist, say so here and take the next one.

## The loops

### 133 The relay stops and refuses like a grown-up
Prompt: a deploy kills the relay in 3 ms and every player's line breaks without a word (close code 1006). A connection that never asks for anything is not counted and stays for a minute or more.
Say goodbye on SIGTERM and SIGINT (1012, service restart), then end within a second. Give a connection 5 seconds to say what it wants. Prove both against a relay process, not a mock.

### 134 Room for everybody the relay can carry
Prompt: measure what an idle player costs the relay in memory. Compare it with the machine (512 MB), the relay's own limit and the limit in `fly.toml`, and make the three agree. The relay's limit must be reached
first, as it answers. Measured: 6000 players 145 MB; Fly.io turned people away at 1000. A check compares the two numbers.

### 135 The site's pages cannot be framed or misread
Prompt: look at the response headers of the public site. Only HTTPS is enforced. Forbid other sites to frame the game, stop browsers guessing file types, keep room codes out of referrers, and refuse devices the
game never uses. Nothing the game loads may break. Check the configuration in `check:all`, and the real answer in `test:live`.

### 136 The second visit does not ask for every sound again
Prompt: the 82 sound files, the sprites and the effects answer `max-age=0`: a returning player's browser asks for each again before it plays. Keep them as the terrain is kept: a day, then the old copy while a newer one is
fetched. A check reads `public/`, so that the next folder is not forgotten.

### 137 A link to the game shows the game
Prompt: paste the address into a chat and search for it. The preview is a plain diamond, the page's title only the name, and nothing says that it is free, in the browser, or what one does. Invitations show no preview where the crawler
obeys `robots.txt`. Make the preview from the menu's own picture and logo, small enough for every chat; give each page its own address for search engines, the game a description they understand, and let invitations be previewed while
they stay unlisted.

### 138 The whole cabinet on a phone
Prompt: in World Crisis on a phone the list of the cabinet shows five of eight chairs (390x844), three on a small one. Whoever wants to ask Intelligence must know to scroll. Make each chair one line, drop what the press beside it already
says, and fold the cards away while the list is open. Look at 390x844 and 360x640.

### 139 World Crisis starts without a freeze
Prompt: one task of 1.3 s stands between the loading screen and the Gulf. Every starting building levels its ground, and each time the same large pieces of rock are carved again. Level all the ground first, carve each piece once, one in
a frame. Measured with `/dev3d?theatre=gulf&war=1&t=60`, twice each: longest task 1364 and 1408 ms before, 315 and 308 ms after.

### 140 The pictures of the buildings are asked for at once
Prompt: 1.5 MB of pictures for buildings and smoke are asked for only when the terrain has been built, four to eight seconds after the press. Let every module name its pictures, and fetch them beside the terrain, and in the menu ahead of
the battle.

### 141 The menu fetches the right land
Prompt: World Crisis is the first and lit item, and yet the menu fetches 1.2 MB of the United States for a quick battle, which then hold up the Gulf. Fetch the land of what is lit or open, and call off the other one.

### 142 A battle alone starts without waiting for the server
Prompt: a battle against bots needs no server, and yet every start waits 0.75 to 1 s for one: its address is new each time, so no cache has it. Choose the next address when the menu opens, and fetch its page then. Measured with a server
one second away: the page opens 0.12 s after the press, and nothing is asked for after it.

### 143 A battle outlives a reload
Prompt: reload the page eight minutes into a battle against bots, and it starts again at 0:00 without a word. A phone does the same by itself when it puts a tab away. The game is deterministic: keep what the player ordered, and play it again
up to the same moment, as an online battle does. Prove that the state is the same, that the battle goes on from there, and that a second reload works too; in a battle and in World Crisis. In the browser: three strikes ordered at ticks 63,
113 and 164, reloaded at 216, all three there afterwards.

### 144 Scrolling the settings leaves the volume alone
Prompt: on a phone a finger that scrolls the settings from a sound's bar changes that sound (Voice from 90 to 60). Up and down scrolls and leaves the level as it was; sideways still sets it. Seen both ways with `--touch`.

### 145 The screenshot tool can be a phone
Prompt: `npm run shot` has no touch screen, so its pictures of a phone show the buttons of a small window with a mouse, and it ignores an unknown option without a word: two of us believed `--touch` worked. Add touch, a swipe, a tap at a
place and a reload, refuse what it does not know, and say so in the skills.

### 146 Enter confirms, and the lobby on its side
Prompt: the menu's bottom line says "Enter: Confirm", yet with a panel open Enter does nothing, on the keys and on a gamepad: it presses the panel's large button while the focus is on nothing else. In the lobby a phone on its side shows the
Earth and hides who sits where behind a see-through bar: the Earth steps aside there and the bar is solid. The switch for the sound is spoken as it is written ("Sound off"), and the talk is a log, not a list with a log's name.

### 147 Choosing a target with a thumb
Prompt: on a phone held upright a chosen card leaves the map hidden under its own panel, the messages and the cards; the view buttons lie on Cancel; GO is lit for empty land and then only repeats its question. While a place is chosen only a
strip of two lines stays at the bottom, as on its side. A tap within 12 tiles of a target takes the target. GO is lit only when the order would be accepted. Every button is 44 px.

### 148 The war room on a phone
Prompt: the recommended order is cut in the middle of the place it names: two lines. A message that leads somewhere is 19 px high: 44 px of touch without looking larger. On its side the cabinet shows all eight chairs in two columns, the deck
says which chair is yours, and the war opens as near as it stands while a target is chosen, not from Libya to Myanmar.

### 149 Never a black battlefield
Prompt: on a phone with 1.6 Mbit/s the cover lifts after 25 s whether the ground is there or not: at least 12 s of black. Wait as long as files keep coming; after 45 s of silence go on without what is missing, in 2D when it is the ground.
After 8 s say how much has come, after 10 s of silence that the line is to blame. Proved with files that never answer (the foliage: 2D after 65 s; the clouds: 3D after 91 s) and with the slow phone: 31 s, then the globe, no black picture.

### 150 Half the land for a phone
Prompt: a phone downloads 3.5 MB of ground pictures and shrinks them to 512 px at once. Make them at half size, let one rule choose the size for the battle and for the menu that fetches ahead, and compare the ground side by side: 910 KB, the
largest mean difference in four places 1.3 of 255.

### 151 The Earth of a phone
Prompt: the loading screen and the battle's globe fetch 2.2 MB of Earth on a phone, in front of the battlefield they stand for. A phone or a slow line gets the 1k set (115 to 150 KB). And the menu fetches a whole battle for somebody who only
looks: on a phone the code alone, the rest once World Crisis or Nation is touched.

### 152 A report that adds up
Prompt: the report after a World Crisis lists losses of 48, 35, 20, 10, 3 and 2 percent of a will that began at 100 and ended at 0: 118. Say what was won back, so that the lines add up as shown (20,000 made-up wars). Then one sentence:
what cost most, and what to do about it next time; for the winner, how to win by more. In the enemy's column "their aims" and "neighbours with them" meant the wrong side.

### 153 Whose aim is what
Prompt: nobody knows what "Strait 45%" at the top left means. "Our aim: coalition, 2 of 5" and "Their aim: blockade, 64%"; on a phone "Our aim 0%". The money and the time run into each other at 360 px: one stands under the other. With the
longest words the bar ends 10 px before the next button at 360 px and 12 px at 1440. The words stand beside the theatre's file, whose content hash stays.

### 154 The globe of a battle
Prompt: over the globe the whole HUD folds away, and with it pause, sound, the menu and the way out: on a phone nothing is left to press but the views. Show them there. And a pulsing red ring in the middle of Iran looks like a target: it is
"the battlefield", from before the globe knew bases and armies, and the capitals have rings too. Every base has its own mark now: take the rings out, with their shaders.

### 155 Send before you buy
Prompt: the lit step of the Air chair says "Buy 6 drones: the store is empty" while 27 drones stand loaded. With two full lots ready the store can wait: they go first. The check says exactly that sentence on the old code. "Ready in 408 s" is
"Ready in 6:48".

### 156 Half the walls for a phone
Prompt: with the land at half size the largest download of a phone's battle is the surfaces of the buildings, 1.4 MB. Half size for a phone, 324 KB: the colours as WebP, the slopes as JPEG with full colour, as WebP blurs its three channels
into each other. A base beside itself: no difference to see.

### 157 Without JavaScript
Prompt: with JavaScript off the menu is dead and "Custom battle" says "Loading setup..." for ever. Say what is missing, on every page, from the one layout they share. And the font of a few small marks no longer loads ahead of the menu.

### 158 Eight chairs on a small phone
Prompt: at 360x640 the second row of chairs disappears behind the Play button, names and all, and your own chair with it. The words around them go first there: what the war is, the heading, the line under Play. All eight chairs, and what
yours does, on one screen.

### 159 What a press does on a unit
Prompt: begin to place a building, then get into a buggy: the notice goes on saying "Placing: tap the outline to build", where there is no outline and a tap turns the view. On a phone on its side it is so long that the order under it slides
behind the buttons. On a unit only the building that waits is named, and where to go for it.

### 160 No more "strength 24"
Prompt: "Build up to strength 24, then attack" and "Attack (6/24)" count in something the game never explains. Follow the advice on what to train until the force is large enough, and say that: "Train about 13 more Light Tanks, then attack",
"Attack early". The E key and the player's guide say the same. The measured stand-in plays as before.

### 161 How long is the wait
Prompt: "Save for an Ore Refinery: $819 of $1,760" stands still for a quarter of a minute, as harvesters bring the money in loads. Say about how long, count down between the loads, and once the time is up say that it comes with the next load.
A bright "Scout the enemy" for the wait was built and taken out again: the stand-in won 113 of 160 battles with it and 119 without. That may be chance, but nothing showed that it helps.

### 162 The first drive does not end in a brook
Prompt: a newcomer gets into the buggy, drives at the enemy as the compass says, and stands in a brook after ten seconds. Look first along a way that can be driven, mark it on the compass ("WAY ROUND"), and say "WATER AHEAD: GO LEFT" before
the stop: 1.1 to 2.1 s ahead in 14 drives, where the hint came 0.7 s after it. Along the marked way the buggy goes from 86 tiles to within 20 of the enemy's base in 15 s. What stands in the fog is not given away.
