<img src="docs/logo.png" width="180" alt="Home Cinema logo">

# Home Cinema for LG webOS TV

A Netflix / Apple TV style app that plays the movies, shows and music on your own NAS, directly on an LG TV.

- Posters, descriptions and episode pictures (optional, from TMDB)
- Continue watching, a Watch Later list, search, and next episode
- Audio track and subtitle selection, remembered for each movie or show
- Subtitle styles and sizes, with extra dimming in HDR movies
- Music with album covers, shuffle, favourites and playlists
- Lyrics that follow the song, in its own script when available (optional, from LRCLIB)
- Profiles, so everyone at home has their own watch history and settings
- Skip intro, playback speed, and a sleep timer
- A connection check that shows whether your network is fast enough for your videos
- Surprise me, which picks a movie you have not watched
- You may also like, which suggests similar titles from your own NAS
- Cast, ratings and collections, and browsing by language or genre
- Kids mode with a PIN
- Your phone as a remote
- Menus in English, Hindi, Kannada and Telugu

The app comes without any movies or music. Use it with files you have the right to play.

## What you need

| | |
|---|---|
| **TV** | An LG webOS TV. Tested only on an LG C5 (webOS 25). Older models may not work. |
| **NAS** | A NAS or PC with a **DLNA media server**. Tested only on a WD My Cloud with Twonky. Others should work if they list "All Videos" and "All Music" style folders, but have not been tried. |
| **Computer** | Windows, Mac or Linux with [Node.js](https://nodejs.org) 20 or newer. Only needed for installing. |
| **Network** | TV, NAS and computer on the same home network. |

## Step 1: Turn on the media server on your NAS

### WD My Cloud

1. In a browser on your computer, open the My Cloud dashboard, usually `http://wdmycloud`, and sign in. If that does not open, use the NAS's IP address.
2. Go to **Settings > Media**. Under **DLNA Media Server**, set **Media Streaming** to **ON**.

   ![Settings, Media: Media Streaming is ON](docs/wd-media-streaming.png)

3. Go to **Shares** and select the share that holds your movies. Under **Share Profile**, set **Media Serving** to **ON**.

   ![Shares, Share Profile: Media Serving is ON](docs/wd-media-serving.png)

4. Do the same for your music share, and any other share you want on the TV. **Public Access** can stay **OFF**.
5. Go back to **Settings > Media** and check the **Media** line. **Videos** and **Music Tracks** should count up as the NAS scans your files. If they stay at 0, press **Rescan** next to **DLNA Database**.

These steps are from a My Cloud with media server version 7.2.9. Newer versions may look different.

### Other NAS models

Look for "DLNA" or "media server" in the settings, turn it on, and choose the folders to share.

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

Movie and show titles are sent to TMDB to find posters, cast and ratings. So is a name you type under **Change the poster**. Music names are sent only if you turn on **Online lyrics**: then the title, singer and album of the song you play go to [lrclib.net](https://lrclib.net). Voice and call recordings are never sent.

## Step 4: Try it on your computer

    npm run dev

Open http://localhost:8377. Use the arrow keys, Enter and Esc. You should see your own library. Press Ctrl+C in the terminal to stop.

Many MKV and 4K files do not play in a computer browser. That is normal; the TV supports more formats.

**Nothing found?** See [Troubleshooting](#troubleshooting) before going on.

## Step 5: Build the app

    npm run package

This creates `dist/com.homecinema.nas_1.11.0_all.ipk`.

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
    npx ares-install --device mytv dist/com.homecinema.nas_1.11.0_all.ipk
    npx ares-launch --device mytv com.homecinema.nas

Home Cinema opens on the TV and stays in its list of apps. You can now turn Key Server off.

## Step 8: Keep it installed

The TV **removes the app when the Developer Mode session runs out**. Open the Developer Mode app about once a month and press **Extend**. Home Cinema reminds you from 10 days before the end. After extending, choose **Settings > Developer Mode > I have extended it** in Home Cinema, because the TV does not tell the app. If it does run out, turn Dev Mode on again and repeat step 7.

## Using it

| To | Do this |
|---|---|
| Search or open Music | Press **Up** from the Play button on the home screen |
| Find an episode | Search for its name, or for example `s2e4` |
| Change audio or subtitles | Press **Down** while a video plays |
| Pause, skip, start over, or set the sleep timer | Press **Up** while a video plays |
| Let the app pick a movie | Choose **Surprise me** on the home screen |
| Skip a show's intro | In one episode, press **Up**, choose **Intro** when the intro starts, and again when it ends. The other episodes then show **Skip intro**; press **OK** |
| Play slower or faster | Press **Up**, then choose **Speed**. The other episodes of a show keep it |
| Fix subtitles that come too early or late | Press **Down**, then choose **Timing** |
| Keep a movie or show for later | Open it, then choose **Watch Later**. It leaves the list when you have watched it |
| Mark as watched, change a wrong poster, or tidy Continue Watching | Open the movie or show, then choose **More** |
| Browse by language, genre or collection | Choose **Browse** at the top of the home screen |
| Sort the movies and shows | Choose **Browse**, then **Sort** at the top right |
| Change the opening logo and sound | Choose **Settings > Opening** at the top of the home screen. Any button skips the opening |
| Check the speed of your network | Choose **Settings > Connection check** at the top of the home screen |
| Add a person | Choose **Profiles** at the top of the home screen |
| Save a song | On the Now playing screen, choose **More**, then **Add to favourites** or **Add to playlist** |
| See songs by singer | Open **Music**, then choose **Singers** |
| Correct an album's name | Open the album, then choose **Rename**. Your files are not changed |
| Change the menu language, or use kids mode | Choose **Settings** at the top of the home screen |
| Change subtitle look and size | Press **Down**, then choose **Style** |

Files are recognised by name. Names like `Movie Name 2010.mkv` and `Show Name S01E02.mkv` work best.

Albums are grouped by the language in their genre tag; the rest are under More Music. Files that look like voice or call recordings are left out on purpose.

Lyrics stored inside the song file (ID3 lyrics in MP3 files) appear on the Now playing screen. For other songs, press **Lyrics** there and choose **Yes, find lyrics** to look them up on lrclib.net, in the song's own script when there is one. Not every song is found. If the words belong to another song, choose **More > Wrong lyrics**. **More > Lyrics style** changes the colour and size, together with the subtitles in movies. To turn this off, use **Settings > Online lyrics**.

### Kids mode

Choose **Settings > Kids mode**, pick a 4-digit PIN, tick what they can watch, and turn it on. Only those titles are shown, and leaving needs the PIN. It limits this app only, not the rest of the TV.

Forgot the PIN? On your computer, run `npm run kids-off -- mytv`.

### Phone remote

1. On the TV, choose **Settings > Phone remote > Turn on**.
2. On a phone on the same Wi-Fi, open the address shown on the TV and type the 6-digit code.

It works while Home Cinema is open. It is off until you turn it on, and **Turn off and forget all phones** disconnects everyone. The connection stays inside your home network but is not encrypted, so use it only on Wi-Fi you trust.

## Backing up

If the TV removes the app, your watch history, languages, favourites, playlists, profiles and settings go with it.
To save them on your computer (needs Node.js 22 or newer):

    npm run backup -- mytv

This opens Home Cinema on the TV and saves a file in the `backups` folder. To put the newest one back after installing again:

    npm run restore -- mytv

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

**A file is missing**: the NAS may not have scanned it yet. On a WD My Cloud, go to **Settings > Media** and press **Rescan**. If that does not help, press **Rebuild**, which makes the list again from the start and can take much longer.

**No posters**: check that `service/tmdb-key.txt` contains only the key, then repeat step 5 and install again.

**A video pauses or jumps slowly**: run **Settings > Connection check**. If the lowest speed is under 25 Mbit/s, 4K movies may pause. Try a network cable, another Wi-Fi channel, or restarting the router.

**A video does not play**: the TV may not support its format.

**Installing fails**: check that Dev Mode is on and the TV's IP address has not changed. If the key is refused, turn Key Server off and on, then repeat the `--getkey` command.

## For developers

- `app/` is the TV app. `service/` runs on the TV, finds the NAS and reads its library, posters and subtitles.
- `npm test` runs the tests. They need no NAS or key.

## Credits and license

This product uses the TMDB API but is not endorsed or certified by TMDB. Lyrics come from [LRCLIB](https://lrclib.net) and belong to their owners. Not affiliated with LG, Western Digital, Netflix or Apple.

[MIT License](LICENSE)
