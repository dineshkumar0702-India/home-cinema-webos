# Home Cinema for LG webOS TV

A Netflix / Apple TV style app that plays the movies, shows and music on your own NAS, directly on an LG TV.

- Posters, descriptions and episode pictures (optional, from TMDB)
- Continue watching, search, and next episode
- Audio track and subtitle selection, remembered for each movie or show
- Subtitle styles and sizes, with extra dimming in HDR movies
- Music with album covers, shuffle and repeat

The app comes without any movies or music. Use it with files you have the right to play.

## What you need

| | |
|---|---|
| **TV** | An LG webOS TV. Tested only on an LG C5 (webOS 25). Older models may not work. |
| **NAS** | A NAS or PC with a **DLNA media server**. Tested only on a WD My Cloud with Twonky. Others should work if they list "All Videos" and "All Music" style folders, but have not been tried. |
| **Computer** | Windows, Mac or Linux with [Node.js](https://nodejs.org) 20 or newer. Only needed for installing. |
| **Network** | TV, NAS and computer on the same home network. |

## Step 1: Turn on the media server on your NAS

On a WD My Cloud, open its dashboard in a browser, then:

1. Go to **Settings > Media** and turn on **DLNA Media Server** (also called Media Streaming).
2. Go to **Shares**, choose the share with your files, and turn on **Media Serving**.
3. Give it time to scan your files.

Names differ between models and versions. On another NAS, look for "DLNA" or "media server" in its settings.

> **Privacy:** a DLNA server has no password. Any device on your home network can see and play what it shares, so keep private files in a share that is not served.

## Step 2: Download the project

Click **Code > Download ZIP** at the top of this page and unzip it. Or, with Git:

    git clone https://github.com/dineshkumar0702-India/home-cinema-webos.git

Open a terminal **in that folder** (the one containing `package.json`) and run:

    npm install

On Windows, use **Command Prompt**. PowerShell may block `npm` and `npx`.

## Step 3: Add posters (optional)

Without this step the app works, but shows titles instead of posters.

1. Create a free account at [themoviedb.org](https://www.themoviedb.org) and get an API key at [Settings > API](https://www.themoviedb.org/settings/api).
2. In the `service` folder, create a text file named `tmdb-key.txt` with only your key in it.

> **Keep your key private.** Git ignores this file, so it is not uploaded with your code. The key **is** stored inside the `.ipk` file you build in step 5, so do not share that file.

Movie and show titles are sent to TMDB to find posters. Music names are never sent anywhere.

## Step 4: Try it on your computer

    npm run dev

Open http://localhost:8377. Use the arrow keys, Enter and Esc. You should see your own library. Press Ctrl+C in the terminal to stop.

Many MKV and 4K files do not play in a computer browser. That is normal; the TV supports more formats.

**Nothing found?** See [Troubleshooting](#troubleshooting) before going on.

## Step 5: Build the app

    npm run package

This creates `dist/com.homecinema.nas_1.0.0_all.ipk`.

## Step 6: Prepare the TV

1. Create a free LG account at [webostv.developer.lge.com](https://webostv.developer.lge.com).
2. On the TV, open the LG app store, then install and open **Developer Mode**.
3. Sign in with that account and turn on **Dev Mode Status**. The TV restarts.
4. Open Developer Mode again and turn on **Key Server**.
5. Note the **IP address** and the **6-character passphrase** on that screen. Capital letters matter.

## Step 7: Install on the TV

Run these one at a time. Replace `TV_IP` and `PASSPHRASE` with your own values:

    npx ares-setup-device --add mytv -i "host=TV_IP" -i "port=9922" -i "username=prisoner"
    npx ares-novacom --device mytv --getkey --passphrase PASSPHRASE
    npx ares-install --device mytv dist/com.homecinema.nas_1.0.0_all.ipk
    npx ares-launch --device mytv com.homecinema.nas

Home Cinema opens on the TV and stays in its list of apps. You can now turn Key Server off.

## Step 8: Keep it installed

The TV **removes the app when the Developer Mode session runs out**. Open the Developer Mode app about once a month and press **Extend**. If it does run out, turn Dev Mode on again and repeat step 7.

## Using it

| To | Do this |
|---|---|
| Search or open Music | Press **Up** from the Play button on the home screen |
| Find an episode | Search for its name, or for example `s2e4` |
| Change audio or subtitles | Press **Down** while a video plays |
| Change subtitle look and size | Press **Down**, then choose **Style** |

Files are recognised by name. Names like `Movie Name 2010.mkv` and `Show Name S01E02.mkv` work best.

Albums are grouped by the language in their genre tag; the rest are under More Music. Files that look like voice or call recordings are left out on purpose.

## Updating

Download the new version (keep your `service/tmdb-key.txt`), then run `npm install`, `npm run package`, and the last two commands of step 7.

## Troubleshooting

**"Can't reach your NAS"**
- Check that the NAS is on, its media server is on, and it is on the same network. Guest Wi-Fi usually blocks this.
- Allow Node.js if your computer's firewall asks.
- Still not found? Create `service/nas-address.txt` containing only the address of your media server's description file, then build and install again. Examples, with your NAS's own IP address:
  - Twonky: `http://192.168.1.50:9000/TMSDeviceDescription.xml`
  - MiniDLNA: `http://192.168.1.50:8200/rootDesc.xml`

**"The NAS has no video section"** or **"no list of all video files"**: your media server arranges its folders in a way the app does not know yet. Please open an issue with the server's name.

**A file is missing**: the NAS may not have scanned it yet. Rescan or rebuild the media library in the NAS settings.

**No posters**: check that `service/tmdb-key.txt` contains only the key, then repeat step 5 and install again.

**A video does not play**: the TV may not support its format.

**Installing fails**: check that Dev Mode is on and the TV's IP address has not changed. If the key is refused, turn Key Server off and on, then repeat the `--getkey` command.

## For developers

- `app/` is the TV app. `service/` runs on the TV, finds the NAS and reads its library, posters and subtitles.
- `npm test` runs the tests. They need no NAS or key.

## Credits and license

This product uses the TMDB API but is not endorsed or certified by TMDB. Not affiliated with LG, Western Digital, Netflix or Apple.

[MIT License](LICENSE)
