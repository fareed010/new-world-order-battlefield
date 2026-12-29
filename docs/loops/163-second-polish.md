# Loops 163-262: the second polish

The owner, on 2026-12-28, after loops 133-162 went live: "run another 100 loops of polishing and improvement".

Six scouts looked first: a newcomer, a player of World Crisis, an attacker of online play, one of the simulation and the bots, one who measured speed and downloads, and one for accessibility, input and words.

The rules are those of [133-after-launch.md](133-after-launch.md): one gap, one commit; see it, change it, see it again the same way; a mistake that a check could have caught gets the check; if the gap turns out not to exist, say so and take
the next one. A loop that changes the simulation raises `SIM_VERSION`, and says so.

## The loops

### 163 An objective without an abbreviation
Prompt: the first sentence of every battle says "destroy every enemy building and MCV", and nothing says what an MCV is. The buildings alone decide it: a nation without any gives up soon after. Say only that, and explain the MCV on the
Controls card and in the player's guide: the truck that can set up a new base.

### 164 No warning is left to be overlooked
Prompt: opening the battle's menu sets a state that nothing reads, and draws the whole screen again for it. The linter had said so for weeks, as a warning that failed nothing. Remove the state and the other warning, and let the checks fail on
any warning: proved with an unused value, which now ends the lint with 1.

### 173 Building without a mouse
Prompt: with the keys alone a building can be chosen but never placed: Enter does nothing. The arrows move the outline tile by tile, the view goes along, Enter builds, and the notice says so.

### 174 A gamepad commands the battlefield
Prompt: with a gamepad the command view answers to two buttons, and the screen names keys of a keyboard. The left stick moves the map under a fixed pointer, A is a tap there: it selects, sends, attacks and builds. Once a pad was used, the screen
names its buttons. Proved with a simulated pad, not with a real one.

### 175 Start is Start
Prompt: no button of a gamepad pauses the battle or opens the menu. Start does both, on a unit too; the Airlift moves to R3. The menu becomes a file of its own that a pad can walk through. A battle against bots stands still while it is open.

### 177 Colours for every eye
Prompt: a newcomer's own green and the enemy's red are 13 apart for an eye without green, where 30 is wanted. Own side blue, allies teal, enemies red. A check measures the distance for full sight and two kinds of colour blindness, and fails on the old pair.

### 176 Esc finds the menu
Prompt: Esc in the command view cancels one thing after the other and then does nothing. With nothing left it opens the menu, and the button says so. Not on the press that closes a panel, nor just after leaving a unit.

### 178 Friend and enemy differ by shape
Prompt: on the minimap and the round map every unit is the same dot, told apart by colour alone. Enemies are triangles.

### 179 One hull, one judgement
Prompt: at 70% the bar over a unit is yellow and its tile green. All panels take the thresholds of the bar; a check compares them.

### 180 The view buttons step aside
Prompt: on an upright phone the build cards cut the view buttons in half. Hide them while the cards are open: four overlaps before, none after.

### 181 Whole words at twice the size
Prompt: at 640x360, which is what a page enlarged to 200% has, the Airstrike's name is cut. The browser test missed it by half a pixel: measure exactly, add that size to the test, and mend the round map it then found on top of a button.

### 182 An order that can be hit, a battlefield that shows its focus
Prompt: the order's text button is 18 px high where 24 are asked, and who reaches the battlefield with Tab sees nothing. Raise it, and draw a ring inside the edge, only for those who came with Tab.

### 203 A loss has a name
Prompt: "A base lost: our will -1%" names no base. Cause: a second sabotage of a base that was already shut, so none was seen to go. Compare until when a base is shut, and name it.

### 200 A ring only while its row is there
Prompt: the gold ring of a row under the pointer stays on the map through five other panels, as a row that is taken away never tells that the pointer left. The ring holds only for the same panel, the same chair and a row that is still listed.

### 202 People, not chairs
Prompt: alone with two chairs the cabinet says "2 of 8 are people". Count people: "1 person, 6 bots".

### 201 A weapon brings its targets
Prompt: the Navy chooses a cruise missile and gets no list of targets, the Air chair does. Choosing any attack weapon opens the list, and afterwards the panel from before comes back. Not on a phone, where a list would cover the map.

### 197 A rifleman is not a carrier
Prompt: one lost rifleman gets the largest red alert in all eight chairs. Keep it for ships, launchers, the carrier and the units of one's own chair; the line about the will tells the rest.

### 198 Alerts say which base
Prompt: "AIR BASE LOST", with up to 35 bases a side. Name it: "CHABAHAR AIR BASE LOST".

### 200 A ring only while its row is there
Prompt: the gold ring of a row under the pointer stays on the map through five other panels, as a row that is taken away never tells that the pointer left. The ring holds only for the same panel, the same chair and a row that is still listed.

### 202 People, not chairs
Prompt: alone with two chairs the cabinet says "2 of 8 are people". Count people: "1 person, 6 bots".

### 201 A weapon brings its targets
Prompt: the Navy chooses a cruise missile and gets no list of targets, the Air chair does. Choosing any attack weapon opens the list, and afterwards the panel from before comes back. Not on a phone, where a list would cover the map.

### 197 A rifleman is not a carrier
Prompt: one lost rifleman gets the largest red alert in all eight chairs. Keep it for ships, launchers, the carrier and the units of one's own chair; the line about the will tells the rest.

### 198 Alerts say which base
Prompt: "AIR BASE LOST", with up to 35 bases a side. Name it: "CHABAHAR AIR BASE LOST".

### 199 Lists that show their rows
Prompt: at 1280x720 the President sees 2 of 10 neighbours. One or two buttons stand on the row's own line, and the talk is one line while a list is open: 9 or 10 of 10 for the chairs that cannot act on them. The President still sees 5 (3 before): his rows have three or four buttons. The browser test counts the other lists, not his.

### 196 The strait has a name
Prompt: the war turns on the Strait of Hormuz, and no picture of the map names it, as a lane tries one place and gives up. Names try several places, then a shorter form, and keep their place for some seconds so that they do not dance. The strait goes first.

### 195 No name under a panel
Prompt: Turkmenistan, Saudi Arabia and the Emirates are written under the panels. The map already keeps off whatever is marked for it; mark the thirteen plates that were not, and let the browser test look for plates without the mark.

### 194 The map keeps clear of the deck
Prompt: the deck hides the south-east of the map: one's own fleet, and the target that is lit first. Reserve the measured height of the deck from the start. The line of a chosen weapon takes the place of the heading and the chair tabs, so the map
does not move when one is chosen. The price: the map is about a sixth smaller at 1280x720.

### 230 Soldiers stand on the ground
Prompt: in third person soldiers seem to hover, with a gap between boots and shadow. The boots do stand: a leg is one texel wide in the shadow map, and its shadow vanishes. Thicken the legs in the shadow alone, and hold both with a check: the lowest vertex on the ground, a leg wide enough to be seen.

### 231 Craters go into the fog
Prompt: shell craters keep full sunlight where the ground is out of sight, and glow like sunflowers. Ground and marks take their fog from one place.

### 232 Fields are not tin roofs
Prompt: fields out of sight are pale stripes, brighter than all around them. Their rows lose most of their contrast there.

### 233 The tank one gets into is in the picture
Prompt: a parked tank is half below the picture when one gets in. The camera took the friends parked behind it for walls and went close above it; friends in the way are faded anyway. Four of 33 places in the test scene, close to buildings, are still too low.

### 234 Custom battle shows that there is more
Prompt: three settings lie below the fold, among them the number of enemies, and nothing says so. The empty plate of a random map is half as high, and every menu panel with more to scroll says "More below".

### 235 Look speed, inverted look, full screen
Prompt: the turning speed is one constant for every mouse. A level from 25% to 300% and a switch for inverted look, the same for mouse, finger and gamepad, and full screen where the browser has it.

### 236 A lock on what is locked
Prompt: missions that cannot be played yet are only a little greyer. A lock stands in place of the number.

### 237 No broken emblem behind the report
Prompt: behind the defeat report the winner's emblem is cut off and looks like grey blocks. It is drawn only where it fits whole.

### 238 Any key, at any time
Prompt: "Press any key" stands there before the page listens: on a slowed machine five of five early presses are lost. The first script keeps them: none of 15.

### 183 A battle is a battle
Prompt: the menu says "Custom battle", the way out "Leave skirmish", the report "Skirmish left", the lobby "match". Everything a player reads says battle, and a lint rule refuses the other words: 18 on the old files.

### 184 HQ is a base
Prompt: "HQ is not answering" means the server, "Back to HQ" the menu, "Enemy HQ" a base. Only the base keeps the name; the same lint rule holds it.

### 185 A message waits for its reader
Prompt: a message with an Undo button goes after eight seconds even while the button has the focus, and arrows never reach it. It waits under pointer and focus, and arrows and a gamepad find it. The question about analytics is one of them.

### 186 After Remove one is not back at the top
Prompt: removing a contact throws the focus away, with eight seconds to find Undo. It goes to the next contact, or to Undo when none is left.

### 187 Left and right are told
Prompt: every row changes with left and right, and the hint says only "Select"; the first press lands on "Back". Say "Change", and start at the first setting.

### 188 The whole room at 1280x720
Prompt: the field for chat, Send and "All details" are cut by the bar at the bottom. All three stand above it.

### 189 Seen and spoken alike
Prompt: "Invite only" looks like a label, is a switch, and is spoken as "List in Matches". It reads "Open to all: On". The views carry the names that are spoken. A lint rule refuses a second name on a switch.

### 190 The tab says what is
Prompt: after leaving a battle the tab still says "Paused". The titles come from one place, with a case for a battle that was left, and carry the name of the game.

### 192 A backup that can be loaded
Prompt: "Back up record" saves a file that nothing can read. "Restore record" reads it, asks before it replaces, and trusts nothing in it: 42 bad files and 567 spoilt fields in the check.

### 191 High contrast
Prompt: with Windows' high contrast colours what is chosen and what has the focus look alike, and the bars of the levels vanish. A thick frame, a dashed one, and the browser's own slider. Seen in Chrome's imitation, not on Windows.

### 193 Settings under their usual names
Prompt: reduced motion is called "Calm camera", the map's colours can be changed only in a battle, and one switch has two names. Name them as other games do, in Settings, once.

### 219 Saving comes after the queue
Prompt: the orders ask for ten units and then for an airfield, and the bank falls to $4 while the promised wait grows from 45 to 65 seconds. Say what is true: "Save for an Airfield ($1,320) after the 10 units in training".

### 222 The army does not fall apart on its way
Prompt: "28 of 44 there", "0 of 45", "35 of 47", "0 of 48": each leg of the march counts anew. On the way it says "Army on the way: 47 units", and counts only at the last line.

### 221 No buggies for the attack
Prompt: during the attack the lit button trains Recon Buggies, as a tank is a little too dear for a moment. The tank stays, greyed out, with its price.

### 220 An army of 45 percent
Prompt: a newcomer who has just trained five units reads "Train about 35 more units", and the number jumps. Say how far the army is, "Army 45% ready to attack", and the next batch. The stand-in won 61 of 80 battles before and after loops 219-222.

### 223 An attack has two sides
Prompt: in an attack that razes ten buildings for nine units the notices tell only of losses. One line has both: "6 buildings destroyed, 4 units lost".

### 225 Space goes where something is
Prompt: Space flies to a supply drop that is over. Events that have ended and alerts older than 30 seconds do not count; with nothing left it says so.

### 224 A choice of three different things
Prompt: after losing a unit "Where to next?" offers three equal riflemen. One card a type, unless health or distance differ clearly, and the first says when it is taken by itself.

### 227 The Airlift speaks plainly
Prompt: "not under fire" beside the Airlift means "you are under fire". Say what to do: "wait: under fire", "front is close: drive", "only from your land".

### 229 Soldiers walk
Prompt: a rifleman "drives" at "road speed", and "You have the wheel" stays above DEFEAT. Words for people on foot, and the notes of a ride end with the battle.

### 226 P is told on a unit
Prompt: on a unit nothing says how to pause. A small "Pause P" stands under the view buttons where a battle can pause.

### 214 One house cannot fill the server
Prompt: the logs that let a reloaded page back in may take 256 MB on a machine of 512, and players from one address drive the server to 481 MB; a crash there ends every battle. 96 MB for all logs, a limit for the heap, 32 running battles an address. The same attack now ends at 254 MB.

### 215 An invite after an update
Prompt: a page older than the server that opens an invite is offered a quick battle, which fails too. It says that there is a new version, with a button to reload.

### 216 A silent loser holds nobody
Prompt: the winner cannot regroup while the loser's page has not confirmed the result. A result that nobody disputes frees the room; it counts for the record only when confirmed, as before.

### 217 Nobody waits for ever
Prompt: in quick play one player who never presses Ready keeps all the others. Once somebody is ready a minute runs, for all to see; then the battle starts without those who are not, and they are told why. Private rooms wait as long as they like.

### 218 A ping is measured, not told
Prompt: a page that claims a ping of ten seconds makes everybody's orders slow at the start. The server times each line itself: 3 ticks instead of 14 for the same claim.

### 165 Ships can leave their yard
Prompt: on several maps the suggested place for a naval yard lies on a pond, and every ship built there is shut in for good. Refuse such a place, say why, and set new ships down where they can sail away. SIM_VERSION is 111 for loops 165 to 172.

### 166 No unit runs up and down the bank
Prompt: an idle buggy that sees an enemy across a river drives 197 tiles in a minute and never fires. A target that cannot be reached is left alone until it comes into range.

### 167 Shift + click waits its turn
Prompt: a move queued after an attack, a capture or a boarding ends it at once. It waits until the first order is carried out.

### 168 A half-full harvester unloads
Prompt: a harvester ordered to the refinery with half a load turns round and goes back to dig. The order holds: it delivers first.

### 169 Emergency Repair is not wasted
Prompt: the power is spent where nothing is damaged, and takes 150 seconds to come back. It costs nothing there, says why, and keeps the aim.

### 170 A refinery is not a free harvester
Prompt: a refinery comes with a harvester and sells for half its price at once, so that building and selling gives cheap harvesters. While its harvester lives it sells for nothing; when that is lost, for half as before. The plain rule, never anything, left broke AI nations without a harvester for good.

### 171 Two empty tiles are no reason
Prompt: a good place for a building is refused as it would close off one or two empty tiles. Allow it, unless ore or a unit is in there.

### 172 Nobody attacks what he has not seen
Prompt: a changed client can order an attack on a building nobody has seen, and so ask the simulation where it is. A target must be in sight or be a building seen before. 100 matches before and after loops 165-172: 15.6 minutes both times, the nations between 45 and 53 percent instead of 43 and 65, much of which may be chance.

### 250 A muted announcer mutes nobody else
Prompt: with the voice at zero the battle still goes quiet for every line that nobody hears, by up to 16 dB. Only a line that is heard makes room for itself.

### 251 A pause is quiet, and an ending ends
Prompt: a repair workshop hammers on through a pause, and the music of a defeat plays on in the menu for ten seconds. Both stop with what they belong to.

### 252 Sounds come back with the line
Prompt: sounds that fail to load in a short break of the connection are gone until the page is loaded again. They are asked for again: 66 of 67 were there four seconds later, the last is music, which asks for itself.

### 253 A weapon sounds like what it fires
Prompt: a gunboat's machine gun booms like a battleship, helicopters fire rockets with the sound of a gun, and a dust storm is one bang. The warhead chooses the sound, and the storm is wind for as long as it blows.

### 254 What matters is heard, once
Prompt: a building captured from the player and the fall of a nation are silent, and an attack on the base sounds its alarm twice. Each kind of alert names its sound or says that it has none; the compiler asks for it.

### 249 A test tests its own folder
Prompt: with several copies of the repository on one machine the browser tests of one use the server of another, and pass on code they never saw. The server of another folder is refused by name, and DEV_PORT gives each its own.

### 248 The whole war on a phone held sideways
Prompt: on a phone held sideways seven marks and two seas of the war lie outside the picture. The cards stand in a column at the left, and the whole theatre beside them, in the same size as before; a finger takes a mark within 22 pixels.

### 260 A ford has a road
Prompt: tracks at river fords begin and end in open country. The search for roads rounded its numbers and gave up on half the ground. On the World map 1 of 58 fords is without a road now, instead of 27; where a road serves one bank only, the other shows mud.

### 261 Weather and water agree
Prompt: smoke stays grey in a dust storm, the sea glitters in the rain, and a pond has surf like an ocean. All three take the weather of the moment. No draw call more.

### 262 A fresh clone does what the README says
Prompt: somebody clones the repository and follows the README: the typecheck fails, the Node version is wrong, a sound test asks for files that are not public. Do it in a real clone, mend what fails, and let a check compare the documents with the files. Forms for faults, ideas and pull requests.

### 228 A ship lies beside the yard, not in it
Prompt: a ship that stops at a naval yard stands inside its hall. The drawn hull lies outside the wall and eases back when the ship sails; the simulation knows nothing of it. (The number was free: its first task was part of 176.)

### The globe's marks and names keep apart
Prompt: an army's flag is drawn across YOUR BASE, and a helicopter's missile is twice as long in flight as under the wing. The name moves aside; near the ground the missile keeps its size.

### 255 A campaign battle stays one
Prompt: after a reload the report of a campaign battle leads to the setup screen, and the battle fought again counts for nothing. It starts the same operation again, or the next one.

### 256 The campaign has levels
Prompt: eight operations, all against the weakest rival, are over in an evening. Recruit, Regular or Seasoned; best time and hardest level are kept, and a defeat offers an easier try. A player who only follows the Field orders can win every operation at every level, the hardest cell 3 or 4 times of 10.

### 257 Every star can be earned
Prompt: the star of White Steppe asks to survive 20 minutes within 15. It asks for the rivals' defeat, and the battle shows how long the star can still be had.

### 258 The campaign has an end
Prompt: after the eighth operation the game says "8 of 8" and nothing more. "Campaign won", a closing sentence, the stars, and the way to the first one missing.

### 259 A war is not a lesson
Prompt: World Crisis matches count as battles learnt from, so that somebody who has only played those gets no help in his first real battle, and too strong a rival. They no longer do.

### 239 A base out of sight costs nothing
Prompt: when a base fades into the fog its worn ground is rebuilt in every frame, 393 times of 393. It is rebuilt when it has changed by an amount one can see: 16 times.

### 240 World Crisis does not freeze at the start
Prompt: as the loading screen lifts the picture stands still for up to a second, on a slow phone for four. The bases of both sides are levelled before that; what is built later is carved beside the game. No long task is left on a desktop.

### 241 The ground is ready before the battle
Prompt: World Crisis takes 5.9 seconds to its first picture. The land of the likely battle is surveyed while the player reads the menu, one at a time and never where memory is short: 2.7 seconds, on a slowed phone 6.2 instead of 8.8.

### 243 No pictures for the flat map
Prompt: every 3D battle loads 75 pictures that only the flat map needs. It loads them when it needs them.

### 244 Sharp when it is seen
Prompt: the globe's finest pictures lie in the graphics card's memory through the whole battle. They come when the view rises: 313 MB instead of 376.

### 245 The figures' font belongs to the battle
Prompt: the menu loads 99 KB of a font that only a battle shows. It comes with the press on Play.

### 204 A President who waits knows for what
Prompt: with nothing to order the President reads "Hypersonic: ready in 6:12". Say what the war aim still takes, with a button that shows its list.

### 205 Three phrases that nobody answered
Prompt: "Let us talk peace", "Save interceptors" and "Wait for me" are said into the void. The bot they are for says how things stand, and only what is true.

### 206 An answer comes at once
Prompt: a bot asked for something it has no money for answers after many seconds or never. It answers within half a second, a no as well.

### 207 Question and answer stay together
Prompt: the words one has just said are pushed away by the news before the answer comes. Both stay for a moment, with one more line.

### 208 Who listened
Prompt: "A neighbour listened to us." Which? "Bahrain listened to us: goodwill +2".

### 209 Red is for mistakes
Prompt: a card that asks for its target does so in red, as if something were wrong. Red only after a tap on a wrong place.

### 210 The war aim, whole
Prompt: the chosen aim is cut off and says 0% without a reason. Shown whole, with "Starts counting in 2:54".

### 211 A light tank is a tank
Prompt: the tanks card counts only the heavy ones, 6 of 10. All of them.

### 212 Numbers with their nouns
Prompt: "1 units", "Need 200", a line cut in the middle. Singular and plural, what a number counts, and words short enough for their card.

### 213 Two chairs with more to do
Prompt: Finance and Intelligence have a decision of their own less than half of the time. Finance gives the sum that completes a purchase, Intelligence finds a known launcher again: over half of the time now. In 48 matches the war went no worse for it. Special Forces stay as they were: nothing tried was better.

### 242 The look speed in the battle
Prompt: who finds the view too fast or too slow finds it out in a battle, and can change it only in the settings. A row in the battle's menu, in effect at once. (The number was free: models made ahead of the battle gained nothing once 241 was in.)

### 246 Under attack: whose units?
Prompt: in World Crisis "Units under attack" speaks for every soldier of the side, and keeps silent about a ship that is hit a second later. Hits follow the rule of the losses. (The number was free: smaller height maps could not be proven right in every browser.)

### 247 An early "Start without sound" counts, without sound
Prompt: loop 238 kept an early key; an early click on "Start without sound" is still lost, and Enter on it starts with sound. The first script remembers which it was. (The number was free: keeping the building kits did not bring the first picture sooner.)

## A second look

With all hundred loops together, six agents attacked the places where the work of different builders meets, and six others repeated every finding on the branch and on the live version. Of 22 findings 20 were real, 15 of them new. All are
settled, nearly all with a check that fails on the code before:

- **Gamepad and keys.** Start ends a pause, as the bar says. P in the open menu goes back to the battle, and no key gives an order behind it. Every row of the menu and every slider of the sound settings can be reached. A building chosen with Tab goes up with Enter. In 2D Start opens the menu. A button skips the word before the report.
- **Pause.** The time to choose on "Where to next?" stands still, and the two titles no longer lie on each other.
- **Phones.** "Leave battle" can be reached at every size. In World Crisis the lit step is read with its price, the bottom row stands still, "Go there" is free, and the words on the cards fit.
- **Online.** A room closed to others waits for the invited friend. Whoever was removed for the wait finds the waiting player again.
- **World Crisis.** The President promises a truce only when one would be signed.
- **Simulation.** An idle scout or gunboat no longer runs up and down the bank before an enemy on the other element (`SIM_VERSION` 112).
- **The rest.** One survey of the land instead of two (100 MB less for up to a minute), the campaign's level after a reload, locks in a light high-contrast theme.

One more agent then attacked the joined repairs and found three faults, now settled: 150 units sent at a target across the shore searched the map on every tick (up to 178 ms; now they take turns), a host who was not ready could hold others by closing
and opening his room, and Start in the battle's menu also pressed the row under it.
