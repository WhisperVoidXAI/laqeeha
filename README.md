<div align="center">

<img src="icon.svg" width="72" alt="Laqeeha logo">

# لاقيها · Laqeeha

**Find a photo by describing it.** Type `جمل في الصحراء` or `a camel in the desert` and the page finds the photo that looks like it, even if its name is `f0041398.jpg`.

[![CI](https://github.com/WhisperVoidXAI/laqeeha/actions/workflows/ci.yml/badge.svg)](https://github.com/WhisperVoidXAI/laqeeha/actions/workflows/ci.yml)
![JavaScript](https://img.shields.io/badge/JavaScript-no%20framework%2C%20no%20build-F7DF1E?logo=javascript&logoColor=black)
![CLIP](https://img.shields.io/badge/CLIP-ViT--B%2F32-8f63ff)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

**[Try it live · جرّبها الآن](https://whispervoidxai.github.io/laqeeha/)**

[English](#how-it-works) · [العربية](#بالعربي)

<img src="docs/screenshots/search.jpg" width="900" alt="Searching for a camel in the desert: the matching photo, its percentage, and the map of all photos">

</div>

Everything runs inside your browser, with no server and no API key. **The photos are never uploaded.** It suits folders full of photos with meaningless names, such as what recovery tools leave behind.

| Start | The glow shows what matched "a happy dog" | Phone |
| --- | --- | --- |
| <img src="docs/screenshots/start.jpg" alt="Start screen"> | <img src="docs/screenshots/glow.jpg" alt="The dog's face lights up"> | <img src="docs/screenshots/mobile.jpg" width="200" alt="Phone layout"> |

## بالعربي

**لاقيها** بتلاقي الصورة من وصفها، مش من اسمها. كل إشي بيشتغل جوا المتصفح، والصور ما بتطلع من جهازك.

1. افتح [الصفحة](https://whispervoidxai.github.io/laqeeha/) واضغط **اختار فولدر الصور**، أو جرّب على الصور الجاهزة.
2. أول مرة بينزّل موديل الذكاء الاصطناعي (156MB) وبيضل محفوظ بالمتصفح.
3. اوصف الصورة بالعربي (فصحى أو عامية) أو بالإنجليزي واضغط Enter. أول بحث بالعربي بينزّل 118MB زيادة، مرة وحدة بس.

للتشغيل على جهازك: نزّل [Node.js](https://nodejs.org) واضغط دبل كليك على `start.bat`. ما في إشي ثاني لازم تنزّله.

## How it works

1. **CLIP reads the photos.** [CLIP](https://github.com/openai/CLIP) (ViT-B/32, by OpenAI) turns every photo into 512 numbers that describe what is in it.
2. **CLIP reads your sentence** and turns it into 512 numbers in the same space. These are the bars under the search box.
3. **The closest photo wins.** Closeness is the cosine similarity between the two lists. If nothing scores above 0.25, the page says that it found nothing.
4. **The percentage** is a softmax over all the photos in the folder, using CLIP's own scale (100). It answers "which of these photos is it?", so two almost identical photos share the percentage between them.
5. **The glow** shows which parts of the photo matter. The page scores the photo again with only one square visible, then with one square hidden, and lights up the squares that change the score. It is measured from the model, so it can land on the grass rather than the ball.
6. **The map** places photos with similar numbers near each other (PCA, then spacing). Lines join each photo to its two nearest neighbours.

## Searching in Arabic

<img src="docs/screenshots/arabic.jpg" width="700" alt="Searching in everyday Arabic for a cat sleeping on the keyboard, with the English translation under the search box">

CLIP knows only English, so an Arabic sentence is translated first, also inside the browser. The page shows the translation it used, so a wrong result is easy to understand.

1. **Everyday words become standard ones.** `بسة نايمة عالكيبورد` turns into `قطة نائمة على لوحة المفاتيح`. The word list is at the top of `arabic.js` and covers common Jordanian and Levantine words.
2. **[OPUS-MT](https://huggingface.co/Helsinki-NLP/opus-mt-ar-en) translates it** to `A sleeping cat on the keyboard`. The model is 118 MB and is downloaded only at the first Arabic search.
3. **Names it gets wrong are protected.** It reads `حمص` as the city of Homs, so a word it knows takes the place of the name and `hummus` goes back in afterwards.

Measured on the 20 sample photos, with sentences written for this test and the same model files the page uses:

| | Right photo first |
| --- | --- |
| 40 new sentences, written after the word list was finished | 37 |
| 59 sentences used while building it | 58 |
| The same 59 with the translation model alone | 53 |
| The same 59 with a [multilingual CLIP](https://huggingface.co/sentence-transformers/clip-ViT-B-32-multilingual-v1) instead | 39 |

The test ran in Node, not in the page. Of the 40 new sentences, 34 also passed the 0.25 limit below which the page shows nothing. Browsers resize photos slightly differently, so a sentence close to the limit can pass in one and fail in the other: `طابة فطبول` scored 0.253 in the test, and the page found nothing. None of 10 descriptions of things that are not in the photos passed it. This is a small test on easy photos, not a benchmark.

## Limits

- Descriptions work in Arabic and English. Unusual everyday words can be mistranslated; the page shows how it understood the sentence.
- CLIP makes mistakes, mostly with place names, counting and text inside photos. Do not use it to identify people.
- JPG, PNG, WebP, GIF, BMP and AVIF. HEIC works only if your browser can open it. Up to 1000 photos at a time.
- Exact copies, broken files and thumbnails under 320px are skipped.

## Run it on your computer

With [Node.js](https://nodejs.org) installed, double-click `start.bat` on Windows, or run:

```bash
node serve.js
```

Then open http://localhost:8787. Opening `index.html` directly does not work, because browsers block modules on `file://`.

## Tests

```bash
npm test
```

There is nothing to install. The tests cover the tokenizer, the Arabic word rules, the files the page needs, the hash of the ONNX Runtime binary, and the local server, including attempts to read files outside its folder. They do not run the model.

In a manual check, one plain description for each of the 20 sample photos found the right photo every time, and `a submarine under water` correctly found nothing. That is a quick check on easy photos, not a benchmark.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | The page |
| `app.js` | Reading photos, search, map, glow |
| `worker.js` | Runs CLIP with ONNX Runtime Web |
| `tokenizer.js` | CLIP's tokenizer |
| `arabic.js` | Everyday Arabic to standard Arabic, then to English |
| `serve.js`, `start.bat` | Local server |
| `vendor/` | ONNX Runtime Web 1.31.1 |
| `samples/` | 20 sample photos |
| `tests/` | Tests |

The settings, such as the 0.25 limit, are at the top of `app.js`. The model files come from Hugging Face at a fixed version, and the page checks their SHA-256 before using them.

## Credits

- CLIP by OpenAI, MIT licence. ONNX files by [Xenova](https://huggingface.co/Xenova/clip-vit-base-patch32).
- OPUS-MT Arabic to English by the Language Technology Research Group at the University of Helsinki, Apache 2.0 licence. ONNX files by [Xenova](https://huggingface.co/Xenova/opus-mt-ar-en).
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) by Microsoft, MIT licence.
- [IBM Plex Sans Arabic](https://github.com/IBM/plex), SIL Open Font License 1.1.
- Sample photos from Wikimedia Commons, CC0 or public domain:

- `01.jpg`: Public domain, https://commons.wikimedia.org/wiki/File:Al_Khaznah_-_PETRA_(34417013340).jpg
- `02.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Camel_in_Gobi_Desert_01.jpg
- `03.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Cat_Sleeping_on_Keyboard.jpg
- `04.jpg`: Public domain, https://commons.wikimedia.org/wiki/File:Watermelon.jpg
- `05.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Morris_8_Series_II_Two_Seater.jpg
- `06.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Nopple_sky_2.jpg
- `07.jpg`: CC0, https://commons.wikimedia.org/wiki/File:%D9%85%D8%B4%D8%B1%D9%88%D8%A8_%D8%B4%D8%A7%D9%89_%D8%A7%D9%84%D9%86%D8%B9%D9%86%D8%A7%D8%B9.jpg
- `08.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Wadi_rum_desert.jpg
- `09.jpg`: Public domain, https://commons.wikimedia.org/wiki/File:Papillon_running_(cropped).JPG
- `10.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Ovation_guitar_detail.JPG
- `11.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Birthday_Cake_Bloomsburg,_Pennsylvania.jpg
- `12.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Sunflower_Fields.jpg
- `13.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Bookshelf_in_mongolia.jpg
- `14.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Fire_in_night.jpg
- `15.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Adidas_soccer_ball_on_a_grass_pitch_(Unsplash).jpg
- `16.jpg`: Public domain, https://commons.wikimedia.org/wiki/File:Snow_Valley_Mountain_(53364175057).jpg
- `17.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Aerial_view_of_clouds_from_airplane_window_(229).jpg
- `18.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Hummus_dish_on_a_plate.jpg
- `19.jpg`: CC0, https://commons.wikimedia.org/wiki/File:Juan_Griego_Sunset.jpg
- `20.jpg`: CC0, https://commons.wikimedia.org/wiki/File:LISBON_IN_THE_NIGHT_RAIN_(10604014063).jpg

## Licence

The code is under the [MIT licence](LICENSE). Full third-party licence texts are in [`THIRD-PARTY.md`](THIRD-PARTY.md).
