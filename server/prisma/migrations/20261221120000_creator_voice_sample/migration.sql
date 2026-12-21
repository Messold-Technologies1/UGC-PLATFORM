-- Creator voice sample: a short recorded clip read from a scripted line.
--
-- Three things land together because they are one feature and splitting them
-- would leave a release where the section renders with nothing to read:
--
--   1. CreatorProfileLanguage."rank"  -- which language is the creator's primary
--   2. "VoiceScriptLine"             -- the scripts, 10 per language
--   3. "CreatorVoiceSample"          -- the recording itself, one per creator
--
-- ---------------------------------------------------------------------------
-- 1. Primary language
--
-- NOT NULL with a default rewrites no rows on PG 11+ (the default is stored in
-- the catalog, not written into every tuple), so this takes no table rewrite
-- and is safe while the API is serving.
--
-- Everyone starts at 0. That deliberately means "no primary chosen yet" rather
-- than "every language is primary": the voice section is the only place the
-- creator is asked to pick one, and until they do there is nothing truthful to
-- record. Readers must handle the no-choice-yet state.
ALTER TABLE "CreatorProfileLanguage" ADD COLUMN "rank" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "CreatorProfileLanguage_creatorProfileId_rank_idx" ON "CreatorProfileLanguage"("creatorProfileId", "rank");

-- ---------------------------------------------------------------------------
-- 2. The scripts
--
-- languageSlug is a loose reference to "CreatorFacetOption"."slug" where
-- dimension = 'LANGUAGE', NOT a foreign key. Re-seeding or pruning the facet
-- catalog is a routine operation in this codebase; a real FK would make it
-- cascade into the scripts, and a language briefly missing from the catalog
-- would take its scripts with it.
CREATE TABLE "VoiceScriptLine" (
    "id" UUID NOT NULL,
    "languageSlug" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VoiceScriptLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VoiceScriptLine_languageSlug_lineNumber_key" ON "VoiceScriptLine"("languageSlug", "lineNumber");

CREATE INDEX "VoiceScriptLine_languageSlug_status_idx" ON "VoiceScriptLine"("languageSlug", "status");

-- ---------------------------------------------------------------------------
-- 3. The recording
--
-- creatorId is UNIQUE: one sample per creator. The creator picks a single
-- primary language and reads one line in it, so a second row would be an
-- ambiguity the UI has no way to present.
--
-- "scriptText" duplicates the line on purpose. These scripts will be corrected
-- by native speakers after launch, and an edit must not retroactively change
-- what an already-recorded clip claims to say. "scriptLineId" survives only to
-- answer "which line do creators pick?", and is SET NULL so deleting a retired
-- script never deletes a creator's recording.
CREATE TABLE "CreatorVoiceSample" (
    "id" UUID NOT NULL,
    "creatorId" UUID NOT NULL,
    "languageSlug" TEXT NOT NULL,
    "scriptLineId" UUID,
    "scriptText" TEXT NOT NULL,
    "audioKey" TEXT NOT NULL,
    "audioUrl" TEXT,
    "durationMs" INTEGER,
    "sizeBytes" INTEGER,
    "contentType" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreatorVoiceSample_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CreatorVoiceSample_creatorId_key" ON "CreatorVoiceSample"("creatorId");

CREATE INDEX "CreatorVoiceSample_scriptLineId_idx" ON "CreatorVoiceSample"("scriptLineId");

CREATE INDEX "CreatorVoiceSample_languageSlug_idx" ON "CreatorVoiceSample"("languageSlug");

ALTER TABLE "CreatorVoiceSample" ADD CONSTRAINT "CreatorVoiceSample_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "CreatorProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CreatorVoiceSample" ADD CONSTRAINT "CreatorVoiceSample_scriptLineId_fkey" FOREIGN KEY ("scriptLineId") REFERENCES "VoiceScriptLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Seed: 200 lines across 20 languages.
--
-- Seeded here rather than in a seed script because deploy.sh runs
-- `prisma migrate deploy` and nothing else -- a script under prisma/ would
-- have to be remembered by hand on every environment, and the section is
-- empty without these rows.
--
-- ON CONFLICT DO NOTHING: the unique key is (languageSlug, lineNumber), so a
-- re-run is a no-op and any line corrected by a native speaker directly in the
-- database survives a replay of this migration.
--
-- "GoCollab" stays in Latin script in every language on purpose. Transliterating
-- a brand name is how creators end up mispronouncing it on camera.
--
-- The "other" language option gets no rows: it is the catalog's free-text
-- escape hatch, so there is no single language to write scripts in. The API
-- falls back to the english set for it.
INSERT INTO "VoiceScriptLine" ("id", "languageSlug", "lineNumber", "text", "status", "createdAt", "updatedAt") VALUES
  (gen_random_uuid(), 'english', 1, 'Hi there! This is my natural voice, and I''m excited to be on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 2, 'Hey! Here''s a little glimpse of how I sound, right here on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 3, 'Hello! This is my voice, and I look forward to creating with you on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 4, 'Hey there! You''re listening to my natural voice, exclusively on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 5, 'Hi! I love bringing stories to life, and this is my voice on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 6, 'Hello there! Let''s create something amazing together, here on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 7, 'Hey! This is how I sound, and I''m ready to create with GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 8, 'Hi there! A little personality, a little creativity, and my real voice on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 9, 'Hello! I''m excited to bring your brand''s story to life through GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'english', 10, 'Hey there! Here''s a quick preview of my voice for your next collaboration on GoCollab.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 1, 'हाय! ये मेरी असली वॉइस है, और GoCollab पर आकर बहुत अच्छा लग रहा है।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 2, 'हैलो! मेरी वॉइस कैसी है, उसकी एक छोटी सी झलक — यहीं, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 3, 'हैलो! ये मेरी वॉइस है। GoCollab पर आपके साथ काम करने का इंतज़ार है।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 4, 'हाय! आप सुन रहे हैं मेरी असली वॉइस — सिर्फ़ GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 5, 'हाय! कहानियों में जान डालना मुझे बहुत पसंद है, और ये रही मेरी वॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 6, 'हैलो! चलिए मिलकर कुछ कमाल बनाते हैं, यहीं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 7, 'हैलो! मेरी वॉइस ऐसी है, और GoCollab के साथ काम करने के लिए तैयार।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 8, 'हाय! थोड़ा सा अंदाज़, थोड़ी सी क्रिएटिविटी, और मेरी असली वॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 9, 'हैलो! आपके ब्रैंड की कहानी GoCollab के ज़रिए सुनाने का बहुत मन है।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 10, 'हाय! आपके अगले कोलैब के लिए मेरी वॉइस की एक छोटी सी प्रिव्यू — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 1, 'హాయ్! ఇది నా అసలు వాయిస్, GoCollab లో ఉన్నందుకు చాలా సంతోషం.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 2, 'హలో! నా వాయిస్ ఎలా ఉంటుందో ఒక చిన్న శాంపిల్ — ఇక్కడే, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 3, 'హలో! ఇది నా వాయిస్. GoCollab లో మీతో కలిసి పని చేయాలని ఉంది.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 4, 'హాయ్! మీరు వింటున్నది నా సహజమైన వాయిస్ — GoCollab లో మాత్రమే.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 5, 'హాయ్! కథలు చెప్పడం అంటే నాకు చాలా ఇష్టం. ఇది నా వాయిస్, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 6, 'హలో! కలిసి ఏదైనా అద్భుతంగా చేద్దాం, ఇక్కడే GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 7, 'హలో! నా వాయిస్ ఇలా ఉంటుంది. GoCollab తో పని చేయడానికి రెడీ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 8, 'హాయ్! కొంచెం పర్సనాలిటీ, కొంచెం క్రియేటివిటీ, నా నిజమైన వాయిస్ — GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 9, 'హలో! మీ బ్రాండ్ కథని GoCollab ద్వారా చెప్పాలని చాలా ఆసక్తిగా ఉంది.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 10, 'హాయ్! మీ నెక్స్ట్ కొలాబ్ కోసం నా వాయిస్ చిన్న ప్రివ్యూ — GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 1, 'हाय! हा माझा खरा व्हॉइस आहे, आणि GoCollab वर येऊन छान वाटतंय.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 2, 'हॅलो! माझा व्हॉइस कसा आहे त्याची एक छोटी झलक — इथेच, GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 3, 'हॅलो! हा माझा व्हॉइस. GoCollab वर तुमच्यासोबत काम करायची उत्सुकता आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 4, 'हाय! तुम्ही ऐकताय तो माझा खरा व्हॉइस — फक्त GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 5, 'हाय! गोष्टी सांगायला मला खूप आवडतं, आणि हा माझा व्हॉइस — GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 6, 'हॅलो! चला मिळून काहीतरी भारी बनवूया, इथेच GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 7, 'हॅलो! माझा व्हॉइस असा आहे, आणि GoCollab सोबत काम करायला तयार.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 8, 'हाय! थोडी पर्सनॅलिटी, थोडी क्रिएटिव्हिटी, आणि माझा खरा व्हॉइस — GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 9, 'हॅलो! तुमच्या ब्रँडची गोष्ट GoCollab मधून सांगायची खूप इच्छा आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 10, 'हाय! तुमच्या पुढच्या कोलॅबसाठी माझ्या व्हॉइसची एक छोटी प्रिव्ह्यू — GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 1, 'ಹಾಯ್! ಇದು ನನ್ನ ನಿಜವಾದ ವಾಯ್ಸ್, GoCollab ನಲ್ಲಿ ಇರೋದು ತುಂಬಾ ಖುಷಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 2, 'ಹಲೋ! ನನ್ನ ವಾಯ್ಸ್ ಹೇಗಿದೆ ಅಂತ ಒಂದು ಸಣ್ಣ ಸ್ಯಾಂಪಲ್ — ಇಲ್ಲೇ, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 3, 'ಹಲೋ! ಇದು ನನ್ನ ವಾಯ್ಸ್. GoCollab ನಲ್ಲಿ ನಿಮ್ಮ ಜೊತೆ ಕೆಲಸ ಮಾಡೋಕೆ ಕಾಯ್ತಿದ್ದೀನಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 4, 'ಹಾಯ್! ನೀವು ಕೇಳ್ತಿರೋದು ನನ್ನ ಒರಿಜಿನಲ್ ವಾಯ್ಸ್ — GoCollab ನಲ್ಲಿ ಮಾತ್ರ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 5, 'ಹಾಯ್! ಕಥೆ ಹೇಳೋದು ಅಂದ್ರೆ ನನಗೆ ತುಂಬಾ ಇಷ್ಟ. ಇದು ನನ್ನ ವಾಯ್ಸ್, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 6, 'ಹಲೋ! ಒಟ್ಟಿಗೆ ಏನಾದ್ರೂ ಸೂಪರ್ ಮಾಡೋಣ, ಇಲ್ಲೇ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 7, 'ಹಲೋ! ನನ್ನ ವಾಯ್ಸ್ ಹೀಗಿದೆ. GoCollab ಜೊತೆ ಕೆಲಸ ಮಾಡೋಕೆ ರೆಡಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 8, 'ಹಾಯ್! ಸ್ವಲ್ಪ ಪರ್ಸನಾಲಿಟಿ, ಸ್ವಲ್ಪ ಕ್ರಿಯೇಟಿವಿಟಿ, ಮತ್ತೆ ನನ್ನ ನಿಜವಾದ ವಾಯ್ಸ್ — GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 9, 'ಹಲೋ! ನಿಮ್ಮ ಬ್ರಾಂಡ್ ಕಥೆಯನ್ನ GoCollab ಮೂಲಕ ಹೇಳೋಕೆ ಕಾಯ್ತಿದ್ದೀನಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 10, 'ಹಾಯ್! ನಿಮ್ಮ ಮುಂದಿನ ಕೊಲ್ಯಾಬ್‌ಗೆ ನನ್ನ ವಾಯ್ಸ್‌ನ ಒಂದು ಸಣ್ಣ ಪ್ರಿವ್ಯೂ — GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 1, 'হাই! এটা আমার আসল ভয়েস, আর GoCollab-এ এসে দারুণ লাগছে।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 2, 'হ্যালো! আমার ভয়েসটা কেমন, তার একটা ছোট্ট ঝলক — এখানেই, GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 3, 'হ্যালো! এটা আমার ভয়েস। GoCollab-এ আপনাদের সঙ্গে কাজ করার অপেক্ষায় আছি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 4, 'হাই! আপনি শুনছেন আমার আসল ভয়েস — শুধু GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 5, 'হাই! গল্প বলতে আমার দারুণ লাগে, আর এটা আমার ভয়েস — GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 6, 'হ্যালো! চলুন একসঙ্গে দারুণ কিছু বানাই, এখানেই GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 7, 'হ্যালো! আমার ভয়েস এরকম, আর GoCollab-এর সঙ্গে কাজ করতে আমি রেডি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 8, 'হাই! একটু পার্সোনালিটি, একটু ক্রিয়েটিভিটি, আর আমার আসল ভয়েস — GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 9, 'হ্যালো! আপনার ব্র্যান্ডের গল্পটা GoCollab-এর মাধ্যমে বলতে খুব ইচ্ছে করছে।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 10, 'হাই! আপনার পরের কোলাবের জন্য আমার ভয়েসের একটা ছোট্ট প্রিভিউ — GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 1, 'ஹாய்! இது என்னோட ரியல் வாய்ஸ், GoCollab-ல இருக்கறது ரொம்ப சந்தோஷம்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 2, 'ஹலோ! என் வாய்ஸ் எப்படி இருக்கும்னு ஒரு சின்ன சாம்பிள் — இங்கேயே, GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 3, 'ஹலோ! இது என் வாய்ஸ். GoCollab-ல உங்களோட சேர்ந்து வேலை செய்ய ஆர்வமா இருக்கேன்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 4, 'ஹாய்! நீங்க கேட்கறது என்னோட இயற்கையான வாய்ஸ் — GoCollab-ல மட்டும்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 5, 'ஹாய்! கதை சொல்றது எனக்கு ரொம்ப பிடிக்கும். இது என் வாய்ஸ், GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 6, 'ஹலோ! சேர்ந்து ஏதாவது அருமையா பண்ணலாம், இங்கேயே GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 7, 'ஹலோ! என் வாய்ஸ் இப்படித்தான் இருக்கும். GoCollab-ஓட வேலை செய்ய ரெடி.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 8, 'ஹாய்! கொஞ்சம் பர்சனாலிட்டி, கொஞ்சம் க்ரியேட்டிவிட்டி, அப்புறம் என்னோட ரியல் வாய்ஸ் — GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 9, 'ஹலோ! உங்க பிராண்ட் கதையை GoCollab மூலமா சொல்ல ஆசையா இருக்கேன்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 10, 'ஹாய்! உங்க அடுத்த கொலாபுக்கு என் வாய்ஸோட ஒரு சின்ன ப்ரிவ்யூ — GoCollab-ல.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 1, 'ਹਾਏ! ਇਹ ਮੇਰੀ ਅਸਲੀ ਵੌਇਸ ਏ, ਤੇ GoCollab ''ਤੇ ਆ ਕੇ ਬੜਾ ਵਧੀਆ ਲੱਗ ਰਿਹਾ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 2, 'ਹੈਲੋ! ਮੇਰੀ ਵੌਇਸ ਕਿਹੋ ਜਿਹੀ ਏ, ਉਹਦੀ ਇੱਕ ਛੋਟੀ ਜਿਹੀ ਝਲਕ — ਇੱਥੇ ਈ, GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 3, 'ਹੈਲੋ! ਇਹ ਮੇਰੀ ਵੌਇਸ ਏ। GoCollab ''ਤੇ ਤੁਹਾਡੇ ਨਾਲ ਕੰਮ ਕਰਨ ਦੀ ਉਡੀਕ ਏ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 4, 'ਹਾਏ! ਤੁਸੀਂ ਸੁਣ ਰਹੇ ਓ ਮੇਰੀ ਅਸਲੀ ਵੌਇਸ — ਸਿਰਫ਼ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 5, 'ਹਾਏ! ਕਹਾਣੀਆਂ ਸੁਣਾਉਣਾ ਮੈਨੂੰ ਬਹੁਤ ਪਸੰਦ ਏ, ਤੇ ਇਹ ਮੇਰੀ ਵੌਇਸ — GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 6, 'ਹੈਲੋ! ਚਲੋ ਰਲ ਕੇ ਕੁਝ ਕਮਾਲ ਬਣਾਈਏ, ਇੱਥੇ ਈ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 7, 'ਹੈਲੋ! ਮੇਰੀ ਵੌਇਸ ਇਹੋ ਜਿਹੀ ਏ, ਤੇ GoCollab ਨਾਲ ਕੰਮ ਕਰਨ ਲਈ ਤਿਆਰ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 8, 'ਹਾਏ! ਥੋੜ੍ਹੀ ਜਿਹੀ ਪਰਸਨੈਲਿਟੀ, ਥੋੜ੍ਹੀ ਜਿਹੀ ਕ੍ਰਿਏਟਿਵਿਟੀ, ਤੇ ਮੇਰੀ ਅਸਲੀ ਵੌਇਸ — GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 9, 'ਹੈਲੋ! ਤੁਹਾਡੇ ਬ੍ਰਾਂਡ ਦੀ ਕਹਾਣੀ GoCollab ਰਾਹੀਂ ਸੁਣਾਉਣ ਦਾ ਬੜਾ ਚਾਅ ਏ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 10, 'ਹਾਏ! ਤੁਹਾਡੇ ਅਗਲੇ ਕੋਲੈਬ ਲਈ ਮੇਰੀ ਵੌਇਸ ਦੀ ਇੱਕ ਛੋਟੀ ਜਿਹੀ ਪ੍ਰੀਵਿਊ — GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 1, 'ഹായ്! ഇത് എന്റെ ശരിക്കുള്ള വോയ്സ് ആണ്, GoCollab-ൽ വന്നതിൽ ഒരുപാട് സന്തോഷം.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 2, 'ഹലോ! എന്റെ വോയ്സ് എങ്ങനെയുണ്ടെന്ന് ഒരു ചെറിയ സാമ്പിൾ — ഇവിടെ തന്നെ, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 3, 'ഹലോ! ഇത് എന്റെ വോയ്സ്. GoCollab-ൽ നിങ്ങളുടെ കൂടെ വർക്ക് ചെയ്യാൻ കാത്തിരിക്കുന്നു.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 4, 'ഹായ്! നിങ്ങൾ കേൾക്കുന്നത് എന്റെ നാച്ചുറൽ വോയ്സ് — GoCollab-ൽ മാത്രം.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 5, 'ഹായ്! കഥ പറയാൻ എനിക്ക് വലിയ ഇഷ്ടമാണ്. ഇത് എന്റെ വോയ്സ്, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 6, 'ഹലോ! ഒരുമിച്ച് എന്തെങ്കിലും കിടിലൻ ചെയ്യാം, ഇവിടെ തന്നെ GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 7, 'ഹലോ! എന്റെ വോയ്സ് ഇങ്ങനെയാണ്. GoCollab-നൊപ്പം വർക്ക് ചെയ്യാൻ റെഡി.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 8, 'ഹായ്! കുറച്ച് പേഴ്സണാലിറ്റി, കുറച്ച് ക്രിയേറ്റിവിറ്റി, പിന്നെ എന്റെ ശരിക്കുള്ള വോയ്സ് — GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 9, 'ഹലോ! നിങ്ങളുടെ ബ്രാൻഡിന്റെ കഥ GoCollab വഴി പറയാൻ ഒരുപാട് ആഗ്രഹമുണ്ട്.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 10, 'ഹായ്! നിങ്ങളുടെ അടുത്ത കൊലാബിന് എന്റെ വോയ്സിന്റെ ഒരു ചെറിയ പ്രിവ്യൂ — GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 1, 'હાય! આ મારો સાચો વોઇસ છે, અને GoCollab પર આવીને બહુ મજા આવે છે.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 2, 'હેલો! મારો વોઇસ કેવો છે એની એક નાની ઝલક — અહીં જ, GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 3, 'હેલો! આ મારો વોઇસ. GoCollab પર તમારી સાથે કામ કરવાની રાહ જોઉં છું.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 4, 'હાય! તમે સાંભળો છો એ મારો અસલી વોઇસ — ફક્ત GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 5, 'હાય! વાર્તા કહેવાનું મને બહુ ગમે છે, અને આ મારો વોઇસ — GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 6, 'હેલો! ચાલો સાથે મળીને કંઈક જબરદસ્ત બનાવીએ, અહીં જ GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 7, 'હેલો! મારો વોઇસ આવો છે, અને GoCollab સાથે કામ કરવા તૈયાર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 8, 'હાય! થોડી પર્સનાલિટી, થોડી ક્રિએટિવિટી, અને મારો સાચો વોઇસ — GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 9, 'હેલો! તમારી બ્રાન્ડની વાર્તા GoCollab દ્વારા કહેવાની બહુ ઇચ્છા છે.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 10, 'હાય! તમારા નેક્સ્ટ કોલેબ માટે મારા વોઇસની એક નાની પ્રિવ્યૂ — GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 1, 'ہائے! یہ میری اصلی وائس ہے، اور GoCollab پر آ کر بہت اچھا لگ رہا ہے۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 2, 'ہیلو! میری وائس کیسی ہے، اس کی ایک چھوٹی سی جھلک — یہیں، GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 3, 'ہیلو! یہ میری وائس ہے۔ GoCollab پر آپ کے ساتھ کام کرنے کا انتظار ہے۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 4, 'ہائے! آپ سن رہے ہیں میری قدرتی وائس — صرف GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 5, 'ہائے! کہانی سنانا مجھے بہت پسند ہے، اور یہ میری وائس — GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 6, 'ہیلو! آئیے مل کر کچھ کمال کا بنائیں، یہیں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 7, 'ہیلو! میری وائس ایسی ہے، اور GoCollab کے ساتھ کام کرنے کے لیے تیار۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 8, 'ہائے! تھوڑی سی پرسنالٹی، تھوڑی سی کریئیٹیوٹی، اور میری اصلی وائس — GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 9, 'ہیلو! آپ کے برانڈ کی کہانی GoCollab کے ذریعے سنانے کا بہت شوق ہے۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 10, 'ہائے! آپ کے اگلے کولیب کے لیے میری وائس کی ایک چھوٹی سی پریویو — GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 1, 'ହାଇ! ଏଇଟା ମୋର ଅସଲି ଭଏସ୍, ଆଉ GoCollab ରେ ଆସି ବହୁତ ଭଲ ଲାଗୁଛି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 2, 'ହେଲୋ! ମୋ ଭଏସ୍ କେମିତି, ତାର ଗୋଟେ ଛୋଟ ଝଲକ — ଏଠି ହିଁ, GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 3, 'ହେଲୋ! ଏଇଟା ମୋର ଭଏସ୍। GoCollab ରେ ଆପଣଙ୍କ ସହ କାମ କରିବାକୁ ଅପେକ୍ଷା କରୁଛି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 4, 'ହାଇ! ଆପଣ ଶୁଣୁଛନ୍ତି ମୋର ପ୍ରାକୃତିକ ଭଏସ୍ — କେବଳ GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 5, 'ହାଇ! ଗପ କହିବାକୁ ମୋତେ ବହୁତ ଭଲ ଲାଗେ, ଆଉ ଏଇଟା ମୋର ଭଏସ୍ — GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 6, 'ହେଲୋ! ଚାଲନ୍ତୁ ମିଶି କିଛି ଦମଦାର ତିଆରି କରିବା, ଏଠି ହିଁ GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 7, 'ହେଲୋ! ମୋର ଭଏସ୍ ଏମିତି। GoCollab ସହ କାମ କରିବାକୁ ରେଡି।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 8, 'ହାଇ! ଟିକେ ପର୍ସନାଲିଟି, ଟିକେ କ୍ରିଏଟିଭିଟି, ଆଉ ମୋର ଅସଲି ଭଏସ୍ — GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 9, 'ହେଲୋ! ଆପଣଙ୍କ ବ୍ରାଣ୍ଡର କାହାଣୀ GoCollab ମାଧ୍ୟମରେ କହିବାକୁ ବହୁତ ଇଚ୍ଛା।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 10, 'ହାଇ! ଆପଣଙ୍କ ପରବର୍ତ୍ତୀ କୋଲାବ ପାଇଁ ମୋ ଭଏସ୍ ର ଗୋଟେ ଛୋଟ ପ୍ରିଭ୍ୟୁ — GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 1, 'হাই! এইটো মোৰ আচল ভইচ, আৰু GoCollab-ত আহি বহুত ভাল লাগিছে।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 2, 'হেল''! মোৰ ভইচটো কেনে, তাৰ এটা সৰু ভাব — ইয়াতেই, GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 3, 'হেল''! এইটো মোৰ ভইচ। GoCollab-ত আপোনালোকৰ সৈতে কাম কৰিবলৈ অপেক্ষাত আছোঁ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 4, 'হাই! আপুনি শুনি আছে মোৰ প্ৰকৃত ভইচ — কেৱল GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 5, 'হাই! গল্প কোৱাটো মোক বহুত ভাল লাগে, আৰু এইটো মোৰ ভইচ — GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 6, 'হেল''! আহক লগ লাগি কিবা ধুনীয়া বনাওঁ, ইয়াতেই GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 7, 'হেল''! মোৰ ভইচ এনেকুৱা। GoCollab-ৰ সৈতে কাম কৰিবলৈ ৰেডি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 8, 'হাই! অলপ পাৰ্চনেলিটি, অলপ ক্ৰিয়েটিভিটি, আৰু মোৰ আচল ভইচ — GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 9, 'হেল''! আপোনাৰ ব্ৰেণ্ডৰ কাহিনীটো GoCollab-ৰ জৰিয়তে ক''বলৈ বহুত ইচ্ছা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 10, 'হাই! আপোনাৰ পিছৰ কলাবৰ বাবে মোৰ ভইচৰ এটা সৰু প্ৰিভিউ — GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 1, 'हाइ! यो मेरो साँचो भ्वाइस हो, र GoCollab मा आएर धेरै खुसी लाग्यो।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 2, 'हेलो! मेरो भ्वाइस कस्तो छ, त्यसको एउटा सानो झलक — यहीँ, GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 3, 'हेलो! यो मेरो भ्वाइस। GoCollab मा तपाईंहरूसँग काम गर्ने पर्खाइमा छु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 4, 'हाइ! तपाईंले सुनिरहनुभएको मेरो प्राकृतिक भ्वाइस हो — GoCollab मा मात्रै।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 5, 'हाइ! कथा भन्न मलाई धेरै मन पर्छ, र यो मेरो भ्वाइस — GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 6, 'हेलो! आउनुहोस् सँगै केही राम्रो बनाऔं, यहीँ GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 7, 'हेलो! मेरो भ्वाइस यस्तै छ, र GoCollab सँग काम गर्न तयार।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 8, 'हाइ! अलिकति पर्सनालिटी, अलिकति क्रिएटिभिटी, र मेरो साँचो भ्वाइस — GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 9, 'हेलो! तपाईंको ब्रान्डको कथा GoCollab मार्फत भन्न धेरै रहर छ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 10, 'हाइ! तपाईंको अर्को कोल्याबका लागि मेरो भ्वाइसको एउटा सानो प्रिभ्यु — GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 1, 'हाय! हो म्हजो खरो व्हॉइस, आनी GoCollab चेर येवन खूब बरें दिसता.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 2, 'हॅलो! म्हजो व्हॉइस कसो आसा, ताची एक ल्हान झलक — हांगाच, GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 3, 'हॅलो! हो म्हजो व्हॉइस. GoCollab चेर तुमच्या वांगडा काम करपाची वाट पळयतां.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 4, 'हाय! तुमी आयकतात तो म्हजो खरो व्हॉइस — फकत GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 5, 'हाय! काणयो सांगपाक म्हाका खूब आवडटा, आनी हो म्हजो व्हॉइस — GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 6, 'हॅलो! चला एकठांय कायतरी बरें करया, हांगाच GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 7, 'हॅलो! म्हजो व्हॉइस असो आसा, आनी GoCollab वांगडा काम करपाक तयार.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 8, 'हाय! थोडी पर्सनॅलिटी, थोडी क्रिएटिव्हिटी, आनी म्हजो खरो व्हॉइस — GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 9, 'हॅलो! तुमच्या ब्रँडाची काणी GoCollab वरवीं सांगपाची खूब इत्सा आसा.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 10, 'हाय! तुमच्या फुडल्या कोलॅबा खातीर म्हज्या व्हॉइसाची एक ल्हान प्रिव्ह्यू — GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 1, 'हाय! ई हमर असली भॉइस अछि, आ GoCollab पर आबि क'' नीक लागि रहल अछि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 2, 'हेलो! हमर भॉइस कहिना अछि, ओकर एकटा छोट झलक — इएह ठाम, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 3, 'हेलो! ई हमर भॉइस। GoCollab पर अहाँ सभक संग काज करबाक प्रतीक्षा अछि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 4, 'हाय! अहाँ सुनि रहल छी हमर असली भॉइस — खाली GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 5, 'हाय! कथा कहब हमरा बहुत नीक लगैत अछि, आ ई हमर भॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 6, 'हेलो! आउ मिलि क'' किछु नीक बनाबी, इएह ठाम GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 7, 'हेलो! हमर भॉइस एहने अछि, आ GoCollab संग काज करबाक लेल तैयार।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 8, 'हाय! थोड़ेक पर्सनालिटी, थोड़ेक क्रिएटिविटी, आ हमर असली भॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 9, 'हेलो! अहाँक ब्रांडक कथा GoCollab दिस स'' कहबाक बड़ इच्छा अछि।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 10, 'हाय! अहाँक अगिला कोलैब लेल हमर भॉइसक एकटा छोट प्रिव्यू — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 1, 'हाय! एह् मेरी असली वॉइस ऐ, ते GoCollab पर आइयै बड़ा चंगा लगदा ऐ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 2, 'हैलो! मेरी वॉइस किस तरह्आं दी ऐ, तिसदी इक निक्की जेही झलक — इत्थै गै, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 3, 'हैलो! एह् मेरी वॉइस ऐ। GoCollab पर तुंदे कन्नै कम्म करने दी उडीक ऐ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 4, 'हाय! तुस सुनै करदे ओ मेरी असली वॉइस — सिर्फ GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 5, 'हाय! कहानी सुनाना मिगी बड़ा चंगा लगदा ऐ, ते एह् मेरी वॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 6, 'हैलो! चलो रलियै कुछ कमाल दा बनाइये, इत्थै गै GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 7, 'हैलो! मेरी वॉइस इस तरह्आं दी ऐ, ते GoCollab कन्नै कम्म करने आस्तै त्यार।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 8, 'हाय! थोड़ी जेही पर्सनैलिटी, थोड़ी जेही क्रिएटिविटी, ते मेरी असली वॉइस — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 9, 'हैलो! तुंदे ब्रांड दी कहानी GoCollab दे राहें सुनाने दा बड़ा चा ऐ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 10, 'हाय! तुंदे अगले कोलैब आस्तै मेरी वॉइस दी इक निक्की जेही प्रिव्यू — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 1, 'नमस्ते! एषा मम स्वाभाविका वाणी, GoCollab इत्यत्र उपस्थितिः मम हर्षाय।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 2, 'नमस्ते! मम वाण्याः अल्पं निदर्शनम् — अत्रैव, GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 3, 'नमस्ते! एषा मम वाणी। GoCollab इत्यत्र भवद्भिः सह रचनायाः प्रतीक्षा अस्ति।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 4, 'नमस्ते! भवान् शृणोति मम स्वाभाविकां वाणीम् — केवलं GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 5, 'नमस्ते! कथाकथनं मम प्रियम्, एषा च मम वाणी — GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 6, 'नमस्ते! मिलित्वा किमपि उत्तमं रचयाम, अत्रैव GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 7, 'नमस्ते! एवं मम वाणी। GoCollab इत्यनेन सह कार्यं कर्तुं सिद्धता अस्ति।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 8, 'नमस्ते! किञ्चित् स्वभावः, किञ्चित् सृजनशीलता, मम सत्या वाणी च — GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 9, 'नमस्ते! भवतः ब्राण्डस्य कथां GoCollab माध्यमेन वक्तुम् उत्सुकता अस्ति।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 10, 'नमस्ते! भवतः आगामिसहकार्याय मम वाण्याः अल्पं निदर्शनम् — GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 1, 'হাই! মসি ঐগী অশেংবা ভোইস নি, অমসুং GoCollab দা লৈবসি যাম্না নুংঙাই।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 2, 'হেলো! ঐগী ভোইস করম্না ওই হায়বগী অপিকপা শেম্বক অমা — মফমসিদা, GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 3, 'হেলো! মসি ঐগী ভোইস নি। GoCollab দা নখোয়গা লোয়ননা থবক তৌনবা ঙাইরি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 4, 'হাই! নখোয়না তারিবসি ঐগী অশেংবা ভোইস নি — GoCollab দা খক্তা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 5, 'হাই! ৱারী শান্নবা ঐহাক যাম্না পাম্মি, অমসুং মসি ঐগী ভোইস — GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 6, 'হেলো! পুন্না অফবা খরা শেমসি, মফমসিদা GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 7, 'হেলো! ঐগী ভোইস অসুম্না ওই। GoCollab গা লোয়ননা থবক তৌনবা শেম্লে।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 8, 'হাই! খরা পর্সোনালিতি, খরা ক্রিয়েতিভিতি, অমসুং ঐগী অশেংবা ভোইস — GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 9, 'হেলো! নখোয়গী ব্রান্দকী ৱারী GoCollab গী খুত্থাংদা হায়নবা যাম্না পাম্মি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 10, 'হাই! নখোয়গী মথংগী কোলাবকীদমক ঐগী ভোইসকী অপিকপা প্রিভিয়ু অমা — GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 1, 'هيلو! هيءَ منهنجي اصلي وائيس آهي، ۽ GoCollab تي اچي ڏاڍو سٺو لڳي رهيو آهي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 2, 'هيلو! منهنجي وائيس ڪهڙي آهي، ان جي هڪ ننڍڙي جھلڪ — هتي ئي، GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 3, 'هيلو! هيءَ منهنجي وائيس آهي. GoCollab تي اوهان سان گڏ ڪم ڪرڻ جو انتظار آهي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 4, 'هاءِ! اوهان ٻڌي رهيا آهيو منهنجي قدرتي وائيس — رڳو GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 5, 'هاءِ! ڪهاڻي ٻڌائڻ مون کي ڏاڍو وڻندو آهي، ۽ هيءَ منهنجي وائيس — GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 6, 'هيلو! اچو گڏجي ڪجهه ڪمال جو ٺاهيون، هتي ئي GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 7, 'هيلو! منهنجي وائيس اهڙي آهي، ۽ GoCollab سان ڪم ڪرڻ لاءِ تيار.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 8, 'هاءِ! ٿوري پرسناليٽي، ٿوري ڪريئيٽيوٽي، ۽ منهنجي اصلي وائيس — GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 9, 'هيلو! اوهان جي برانڊ جي ڪهاڻي GoCollab ذريعي ٻڌائڻ جو ڏاڍو شوق آهي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 10, 'هاءِ! اوهان جي ايندڙ ڪوليب لاءِ منهنجي وائيس جو هڪ ننڍڙو پريويو — GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("languageSlug", "lineNumber") DO NOTHING;
