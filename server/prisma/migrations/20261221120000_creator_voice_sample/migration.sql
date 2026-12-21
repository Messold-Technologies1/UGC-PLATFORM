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
  (gen_random_uuid(), 'hindi', 1, 'नमस्ते! ये रही मेरी आवाज़ — बिल्कुल जैसी है, वैसी ही, यहाँ GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 2, 'ज़रा सुनिए... बात करने का मेरा अंदाज़ यही है, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 3, 'आवाज़ में अपनापन हो तो बात सीधी दिल तक पहुँचती है। मिलते हैं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 4, 'कैमरे के सामने दिखना जितना ज़रूरी, उतनी ही आवाज़ भी। ये रही मेरी, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 5, 'आपके ब्रांड की बात, मेरी आवाज़ में। शुरू करते हैं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 6, 'रटी हुई स्क्रिप्ट नहीं, सीधी-सादी बातचीत — यही मैं हूँ, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 7, 'आवाज़ पसंद आई? तो आगे की बात GoCollab पर करते हैं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 8, 'हर प्रोडक्ट के पीछे एक कहानी होती है — उसे आवाज़ देने के लिए GoCollab पर तैयार हूँ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 9, 'थोड़ी गर्मजोशी, थोड़ा भरोसा — यही मेरी आवाज़ की पहचान है, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'hindi', 10, 'चलिए, आपका अगला कैंपेन मेरी आवाज़ से शुरू करते हैं — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 1, 'నమస్కారం! ఇదిగో నా గొంతు — ఎలాంటి హంగూ ఆర్భాటం లేకుండా, ఇక్కడ GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 2, 'కాస్త వినండి... నా మాట తీరు ఇదే, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 3, 'గొంతులో ఆత్మీయత ఉంటే, చెప్పేది నేరుగా మనసుకు తాకుతుంది. కలుద్దాం GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 4, 'కెమెరా ముందు కనిపించడం ఎంత ముఖ్యమో, గొంతు కూడా అంతే. ఇదిగో నాది, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 5, 'మీ బ్రాండ్ మాట, నా గొంతులో. మొదలుపెడదాం GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 6, 'బట్టీ పట్టిన స్క్రిప్ట్ కాదు, మామూలు మాటలే — ఇదే నేను, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 7, 'గొంతు నచ్చిందా? అయితే మిగతాది GoCollab లో మాట్లాడుకుందాం.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 8, 'ప్రతి ప్రొడక్ట్ వెనుక ఒక కథ ఉంటుంది — దానికి గొంతునివ్వడానికి GoCollab లో సిద్ధంగా ఉన్నాను.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 9, 'కొంచెం ఆప్యాయత, కొంచెం నమ్మకం — అదే నా గొంతు ప్రత్యేకత, GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'telugu', 10, 'రండి, మీ తదుపరి క్యాంపెయిన్ నా గొంతుతో మొదలుపెడదాం — GoCollab లో.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 1, 'नमस्कार! हा माझा आवाज — जसा आहे तसाच, इथे GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 2, 'जरा ऐका... माझी बोलण्याची ढब हीच आहे, GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 3, 'आवाजात आपलेपणा असला की गोष्ट थेट मनाला भिडते. भेटूया GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 4, 'कॅमेऱ्यासमोर दिसणं जितकं महत्त्वाचं, तितकाच आवाजही. हा माझा, GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 5, 'तुमच्या ब्रँडची गोष्ट, माझ्या आवाजात. सुरुवात करूया GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 6, 'पाठ केलेली स्क्रिप्ट नाही, सहज गप्पा — हीच माझी ओळख, GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 7, 'आवाज आवडला का? मग पुढचं बोलूया GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 8, 'प्रत्येक प्रॉडक्टमागे एक गोष्ट असते — तिला आवाज द्यायला GoCollab वर तयार आहे.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 9, 'थोडा जिव्हाळा, थोडा विश्वास — हेच माझ्या आवाजाचं वैशिष्ट्य, GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'marathi', 10, 'चला, तुमचं पुढचं कॅम्पेन माझ्या आवाजाने सुरू करूया — GoCollab वर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 1, 'ನಮಸ್ಕಾರ! ಇದು ನನ್ನ ಧ್ವನಿ — ಯಾವ ಅಲಂಕಾರವೂ ಇಲ್ಲದೆ, ಇಲ್ಲಿ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 2, 'ಸ್ವಲ್ಪ ಕೇಳಿ... ನನ್ನ ಮಾತಿನ ಶೈಲಿ ಇದೇ, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 3, 'ಧ್ವನಿಯಲ್ಲಿ ಆಪ್ತತೆ ಇದ್ದರೆ ಮಾತು ನೇರ ಮನಸ್ಸಿಗೆ ತಾಕುತ್ತದೆ. ಸಿಗೋಣ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 4, 'ಕ್ಯಾಮೆರಾ ಮುಂದೆ ಕಾಣುವಷ್ಟೇ ಮುಖ್ಯ ಧ್ವನಿಯೂ ಕೂಡ. ಇದು ನನ್ನದು, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 5, 'ನಿಮ್ಮ ಬ್ರಾಂಡ್‌ನ ಮಾತು, ನನ್ನ ಧ್ವನಿಯಲ್ಲಿ. ಶುರು ಮಾಡೋಣ GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 6, 'ಬಾಯಿಪಾಠ ಮಾಡಿದ ಸ್ಕ್ರಿಪ್ಟ್ ಅಲ್ಲ, ಸಹಜ ಮಾತುಕತೆ — ಇದೇ ನಾನು, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 7, 'ಧ್ವನಿ ಇಷ್ಟವಾಯಿತಾ? ಹಾಗಾದರೆ ಮುಂದಿನದನ್ನು GoCollab ನಲ್ಲಿ ಮಾತನಾಡೋಣ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 8, 'ಪ್ರತಿ ಉತ್ಪನ್ನದ ಹಿಂದೆ ಒಂದು ಕಥೆ ಇರುತ್ತದೆ — ಅದಕ್ಕೆ ಧ್ವನಿ ನೀಡಲು GoCollab ನಲ್ಲಿ ಸಿದ್ಧ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 9, 'ಸ್ವಲ್ಪ ಆತ್ಮೀಯತೆ, ಸ್ವಲ್ಪ ನಂಬಿಕೆ — ಅದೇ ನನ್ನ ಧ್ವನಿಯ ಗುರುತು, GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'kannada', 10, 'ಬನ್ನಿ, ನಿಮ್ಮ ಮುಂದಿನ ಕ್ಯಾಂಪೇನ್ ನನ್ನ ಧ್ವನಿಯಿಂದ ಶುರುವಾಗಲಿ — GoCollab ನಲ್ಲಿ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 1, 'নমস্কার! এই যে আমার গলা — যেমন, ঠিক তেমনই, এখানে GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 2, 'একটু শুনুন... আমি এভাবেই কথা বলি, GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 3, 'গলায় আন্তরিকতা থাকলে কথা সোজা মনে গিয়ে পৌঁছয়। দেখা হবে GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 4, 'ক্যামেরার সামনে যতটা, গলার স্বরও ততটাই জরুরি। এই নিন আমার, GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 5, 'আপনার ব্র্যান্ডের কথা, আমার গলায়। শুরু করা যাক GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 6, 'মুখস্থ স্ক্রিপ্ট নয়, সহজ আড্ডা — এটাই আমি, GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 7, 'গলা পছন্দ হলো? তাহলে বাকিটা কথা হোক GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 8, 'প্রতিটা প্রোডাক্টের পিছনে একটা গল্প থাকে — সেটায় গলা দিতে GoCollab-এ তৈরি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 9, 'একটু আন্তরিকতা, একটু ভরসা — এটাই আমার গলার পরিচয়, GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bengali', 10, 'চলুন, আপনার পরের ক্যাম্পেইন আমার গলায় শুরু হোক — GoCollab-এ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 1, 'வணக்கம்! இதுதான் என் குரல் — எந்த அலங்காரமும் இல்லாமல், இங்கே GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 2, 'கொஞ்சம் கேளுங்க... நான் இப்படித்தான் பேசுவேன், GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 3, 'குரலில் நெருக்கம் இருந்தா, சொல்றது நேரா மனசுக்குப் போயிடும். சந்திப்போம் GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 4, 'கேமராவுக்கு முன்னாடி தெரியறது எவ்வளவு முக்கியமோ, குரலும் அவ்வளவு. இதோ என்னுடையது, GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 5, 'உங்க பிராண்டோட கதை, என் குரலில். ஆரம்பிக்கலாம் GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 6, 'மனப்பாடம் பண்ண ஸ்கிரிப்ட் இல்ல, சாதாரண பேச்சு — இதுதான் நான், GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 7, 'குரல் பிடிச்சிருக்கா? அப்போ மீதியை GoCollab-ல் பேசலாம்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 8, 'ஒவ்வொரு பொருளுக்கும் பின்னாடி ஒரு கதை இருக்கு — அதுக்கு குரல் கொடுக்க GoCollab-ல் தயார்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 9, 'கொஞ்சம் அன்பு, கொஞ்சம் நம்பிக்கை — அதுதான் என் குரலோட அடையாளம், GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'tamil', 10, 'வாங்க, உங்க அடுத்த கேம்பெயின் என் குரலில் ஆரம்பிக்கலாம் — GoCollab-ல்.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 1, 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ! ਇਹ ਰਹੀ ਮੇਰੀ ਆਵਾਜ਼ — ਜਿਵੇਂ ਦੀ ਹੈ, ਉਵੇਂ ਦੀ, ਇੱਥੇ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 2, 'ਜ਼ਰਾ ਸੁਣੋ... ਮੇਰੀ ਗੱਲਬਾਤ ਦਾ ਅੰਦਾਜ਼ ਇਹੀ ਹੈ, GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 3, 'ਆਵਾਜ਼ ਵਿੱਚ ਅਪਣੱਤ ਹੋਵੇ ਤਾਂ ਗੱਲ ਸਿੱਧੀ ਦਿਲ ਤੱਕ ਪਹੁੰਚਦੀ ਹੈ। ਮਿਲਦੇ ਹਾਂ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 4, 'ਕੈਮਰੇ ਅੱਗੇ ਦਿਸਣਾ ਜਿੰਨਾ ਜ਼ਰੂਰੀ, ਓਨੀ ਹੀ ਆਵਾਜ਼ ਵੀ। ਇਹ ਰਹੀ ਮੇਰੀ, GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 5, 'ਤੁਹਾਡੇ ਬ੍ਰਾਂਡ ਦੀ ਗੱਲ, ਮੇਰੀ ਆਵਾਜ਼ ਵਿੱਚ। ਸ਼ੁਰੂ ਕਰੀਏ GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 6, 'ਰਟੀ ਹੋਈ ਸਕ੍ਰਿਪਟ ਨਹੀਂ, ਸਿੱਧੀ-ਸਾਦੀ ਗੱਲਬਾਤ — ਇਹੀ ਮੈਂ ਹਾਂ, GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 7, 'ਆਵਾਜ਼ ਪਸੰਦ ਆਈ? ਫਿਰ ਅਗਲੀ ਗੱਲ GoCollab ''ਤੇ ਕਰਦੇ ਹਾਂ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 8, 'ਹਰ ਪ੍ਰੋਡਕਟ ਦੇ ਪਿੱਛੇ ਇੱਕ ਕਹਾਣੀ ਹੁੰਦੀ ਹੈ — ਉਸਨੂੰ ਆਵਾਜ਼ ਦੇਣ ਲਈ GoCollab ''ਤੇ ਤਿਆਰ ਹਾਂ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 9, 'ਥੋੜ੍ਹਾ ਨਿੱਘ, ਥੋੜ੍ਹਾ ਭਰੋਸਾ — ਇਹੀ ਮੇਰੀ ਆਵਾਜ਼ ਦੀ ਪਛਾਣ ਹੈ, GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'punjabi', 10, 'ਆਓ, ਤੁਹਾਡੀ ਅਗਲੀ ਮੁਹਿੰਮ ਮੇਰੀ ਆਵਾਜ਼ ਨਾਲ ਸ਼ੁਰੂ ਕਰੀਏ — GoCollab ''ਤੇ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 1, 'നമസ്കാരം! ഇതാണ് എന്റെ ശബ്ദം — ഒരു മിനുക്കുപണിയും ഇല്ലാതെ, ഇവിടെ GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 2, 'ഒന്ന് കേൾക്കൂ... ഞാൻ ഇങ്ങനെയാണ് സംസാരിക്കുന്നത്, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 3, 'ശബ്ദത്തിൽ ആത്മാർത്ഥതയുണ്ടെങ്കിൽ വാക്കുകൾ നേരെ മനസ്സിലെത്തും. കാണാം GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 4, 'ക്യാമറയ്ക്ക് മുന്നിലെ കാഴ്ചപോലെ തന്നെ പ്രധാനമാണ് ശബ്ദവും. ഇതാ എന്റേത്, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 5, 'നിങ്ങളുടെ ബ്രാൻഡിന്റെ വാക്ക്, എന്റെ ശബ്ദത്തിൽ. തുടങ്ങാം GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 6, 'കാണാപ്പാഠം പഠിച്ച സ്ക്രിപ്റ്റല്ല, സാധാരണ സംസാരം — അതാണ് ഞാൻ, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 7, 'ശബ്ദം ഇഷ്ടപ്പെട്ടോ? എങ്കിൽ ബാക്കി GoCollab-ൽ സംസാരിക്കാം.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 8, 'ഓരോ ഉൽപ്പന്നത്തിനും പിന്നിൽ ഒരു കഥയുണ്ട് — അതിന് ശബ്ദം നൽകാൻ GoCollab-ൽ ഒരുക്കമാണ്.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 9, 'അൽപ്പം സ്നേഹം, അൽപ്പം വിശ്വാസം — അതാണ് എന്റെ ശബ്ദത്തിന്റെ മുഖമുദ്ര, GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'malayalam', 10, 'വരൂ, നിങ്ങളുടെ അടുത്ത കാമ്പയിൻ എന്റെ ശബ്ദത്തിൽ തുടങ്ങാം — GoCollab-ൽ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 1, 'નમસ્તે! આ રહ્યો મારો અવાજ — જેવો છે તેવો, અહીં GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 2, 'જરા સાંભળો... મારી વાત કરવાની રીત આ જ છે, GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 3, 'અવાજમાં આત્મીયતા હોય તો વાત સીધી દિલ સુધી પહોંચે. મળીએ GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 4, 'કૅમેરા સામે દેખાવું જેટલું જરૂરી, એટલો જ અવાજ પણ. આ રહ્યો મારો, GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 5, 'તમારી બ્રાન્ડની વાત, મારા અવાજમાં. શરૂ કરીએ GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 6, 'ગોખેલી સ્ક્રિપ્ટ નહીં, સહજ વાતચીત — આ જ હું છું, GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 7, 'અવાજ ગમ્યો? તો આગળની વાત GoCollab પર કરીએ.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 8, 'દરેક પ્રોડક્ટ પાછળ એક વાર્તા હોય છે — એને અવાજ આપવા GoCollab પર તૈયાર છું.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 9, 'થોડી હૂંફ, થોડો ભરોસો — એ જ મારા અવાજની ઓળખ છે, GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'gujarati', 10, 'ચાલો, તમારું આગામી કૅમ્પેન મારા અવાજથી શરૂ કરીએ — GoCollab પર.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 1, 'آداب! یہ رہی میری آواز — جیسی ہے، ویسی ہی، یہاں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 2, 'ذرا سنیے... میرے بات کرنے کا انداز یہی ہے، GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 3, 'آواز میں اپنائیت ہو تو بات سیدھی دل تک پہنچتی ہے۔ ملتے ہیں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 4, 'کیمرے کے سامنے دکھنا جتنا ضروری، اتنی ہی آواز بھی۔ یہ رہی میری، GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 5, 'آپ کے برانڈ کی بات، میری آواز میں۔ شروع کرتے ہیں GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 6, 'رٹی ہوئی اسکرپٹ نہیں، سیدھی سادی گفتگو — یہی میں ہوں، GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 7, 'آواز پسند آئی؟ تو آگے کی بات GoCollab پر کرتے ہیں۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 8, 'ہر پروڈکٹ کے پیچھے ایک کہانی ہوتی ہے — اسے آواز دینے کے لیے GoCollab پر تیار ہوں۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 9, 'تھوڑی گرمجوشی، تھوڑا بھروسہ — یہی میری آواز کی پہچان ہے، GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'urdu', 10, 'آئیے، آپ کی اگلی مہم میری آواز سے شروع کرتے ہیں — GoCollab پر۔', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 1, 'ନମସ୍କାର! ଏଇ ତ ମୋ ସ୍ୱର — ଯେମିତି ଅଛି ସେମିତି, ଏଠି GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 2, 'ଟିକେ ଶୁଣନ୍ତୁ... ମୁଁ ଏମିତି ହିଁ କଥା କହେ, GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 3, 'ସ୍ୱରରେ ଆପଣାପଣ ଥିଲେ କଥା ସିଧା ମନକୁ ଯାଇ ଲାଗେ। ଦେଖା ହେବ GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 4, 'କ୍ୟାମେରା ଆଗରେ ଦେଖାଯିବା ଯେତେ ଜରୁରୀ, ସ୍ୱର ବି ସେତିକି। ଏଇ ତ ମୋର, GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 5, 'ଆପଣଙ୍କ ବ୍ରାଣ୍ଡର କଥା, ମୋ ସ୍ୱରରେ। ଆରମ୍ଭ କରିବା GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 6, 'ପାଠ କରିଥିବା ସ୍କ୍ରିପ୍ଟ ନୁହେଁ, ସହଜ କଥାବାର୍ତ୍ତା — ଏଇଆ ହିଁ ମୁଁ, GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 7, 'ସ୍ୱର ଭଲ ଲାଗିଲା? ତେବେ ବାକି କଥା GoCollab ରେ ହେଉ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 8, 'ପ୍ରତ୍ୟେକ ପ୍ରଡକ୍ଟ ପଛରେ ଗୋଟିଏ କାହାଣୀ ଥାଏ — ତାକୁ ସ୍ୱର ଦେବାକୁ GoCollab ରେ ପ୍ରସ୍ତୁତ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 9, 'ଟିକେ ଆନ୍ତରିକତା, ଟିକେ ଭରସା — ଏଇଟା ହିଁ ମୋ ସ୍ୱରର ପରିଚୟ, GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'odia', 10, 'ଆସନ୍ତୁ, ଆପଣଙ୍କ ପରବର୍ତ୍ତୀ ଅଭିଯାନ ମୋ ସ୍ୱରରୁ ଆରମ୍ଭ ହେଉ — GoCollab ରେ।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 1, 'নমস্কাৰ! এইয়া মোৰ মাত — যেনেকুৱা আছে তেনেকুৱাই, ইয়াত GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 2, 'অলপ শুনক... মই এনেকৈয়ে কথা পাতোঁ, GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 3, 'মাতত আপোনত্ব থাকিলে কথা পোনে পোনে মনলৈ যায়। লগ পাম GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 4, 'কেমেৰাৰ সন্মুখত দেখা যোৱাটো যিমান দৰকাৰী, মাতো সিমানেই। এইয়া মোৰটো, GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 5, 'আপোনাৰ ব্ৰেণ্ডৰ কথা, মোৰ মাতেৰে। আৰম্ভ কৰোঁ আহক GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 6, 'মুখস্থ কৰা স্ক্ৰিপ্ট নহয়, সহজ কথা-বতৰা — এইটোৱেই মই, GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 7, 'মাত ভাল লাগিল নেকি? তেন্তে বাকীখিনি GoCollab-ত কথা হওক।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 8, 'প্ৰতিটো প্ৰডাক্টৰ পিছত এটা কাহিনী থাকে — তাক মাত দিবলৈ GoCollab-ত সাজু।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 9, 'অলপ আন্তৰিকতা, অলপ বিশ্বাস — এইটোৱেই মোৰ মাতৰ চিনাকি, GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'assamese', 10, 'আহক, আপোনাৰ পৰৱৰ্তী অভিযান মোৰ মাতেৰে আৰম্ভ হওক — GoCollab-ত।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 1, 'नमस्ते! यो रह्यो मेरो स्वर — जस्तो छ उस्तै, यहाँ GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 2, 'एकछिन सुन्नुहोस्... म यसरी नै बोल्छु, GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 3, 'स्वरमा अपनत्व भयो भने कुरा सिधै मनमा पुग्छ। भेटौंला GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 4, 'क्यामेरा अगाडि देखिनु जति जरुरी छ, स्वर पनि त्यति नै। यो रह्यो मेरो, GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 5, 'तपाईंको ब्रान्डको कुरा, मेरो स्वरमा। सुरु गरौं GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 6, 'घोकेको स्क्रिप्ट होइन, सहज कुराकानी — यही हुँ म, GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 7, 'स्वर मन पर्‍यो? त्यसो भए बाँकी कुरा GoCollab मा गरौं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 8, 'हरेक प्रोडक्टको पछाडि एउटा कथा हुन्छ — त्यसलाई स्वर दिन GoCollab मा तयार छु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 9, 'अलिकति न्यानोपन, अलिकति भरोसा — यही हो मेरो स्वरको चिनारी, GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'nepali', 10, 'आउनुहोस्, तपाईंको अर्को अभियान मेरो स्वरबाट सुरु गरौं — GoCollab मा।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 1, 'नमस्कार! हो म्हजो आवाज — जसो आसा तसोच, हांगा GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 2, 'जरा आयकात... हांव अशेंच उलयतां, GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 3, 'आवाजांत आपलेपण आसलें जाल्यार उतर थेट काळजाक लागता. मेळूंया GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 4, 'कॅमेऱ्या मुखार दिसप जितलें गरजेचें, तितलोच आवाजय. हो म्हजो, GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 5, 'तुमच्या ब्रँडाची गजाल, म्हज्या आवाजांत. सुरवात करूंया GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 6, 'घोकून घेतिल्ली स्क्रिप्ट न्हय, सादी गजाल — हांव हीच, GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 7, 'आवाज आवडलो? तर फुडली गजाल GoCollab चेर करूंया.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 8, 'दर एका प्रॉडक्टा फाटल्यान एक कथा आसता — तिका आवाज दिवपाक GoCollab चेर तयार आसां.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 9, 'थोडो ओलावो, थोडो भरवसो — हेंच म्हज्या आवाजाचें खाशेलेपण, GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'konkani', 10, 'येयात, तुमची फुडली मोहीम म्हज्या आवाजान सुरू करूंया — GoCollab चेर.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 1, 'प्रणाम! ई रहल हमर स्वर — जेहन अछि तेहने, एतय GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 2, 'जरा सुनू... हम एहिना गप्प करैत छी, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 3, 'स्वरमे अपनापन रहै त'' बात सोझे मनमे जा लगैत अछि। भेट हएत GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 4, 'कैमराक सोझाँ देखाएब जतेक जरूरी, ओतबे स्वरो। ई रहल हमर, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 5, 'अहाँक ब्रांडक बात, हमर स्वरमे। शुरू करी GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 6, 'रटल स्क्रिप्ट नहि, सहज गप्प-सप्प — इएह छी हम, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 7, 'स्वर नीक लागल? तखन आगाँक बात GoCollab पर होअय।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 8, 'हर प्रोडक्टक पाछाँ एकटा कथा रहैत अछि — ओकरा स्वर देबाक लेल GoCollab पर तैयार छी।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 9, 'थोड़ेक अपनापन, थोड़ेक भरोसा — इएह हमर स्वरक पहचान, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'maithili', 10, 'आउ, अहाँक अगिला अभियान हमर स्वरसँ शुरू होअय — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 1, 'नमस्कार! एह् ऐ मेरी आवाज़ — जिस चाल्ली दी ऐ, ओस चाल्ली दी, इत्थै GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 2, 'जरा सुनो... मेरी गल्लबात दा अंदाज़ एह्यै ऐ, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 3, 'आवाज़ च अपनापन होवै ता गल्ल सिद्धी दिल तगर पुज्जदी ऐ। मिलने आं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 4, 'कैमरे सामने दिक्खना जिन्ना जरूरी, ओन्नी गै आवाज़ बी। एह् ऐ मेरी, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 5, 'तुंदे ब्रांड दी गल्ल, मेरी आवाज़ च। शुरू करने आं GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 6, 'रटी दी स्क्रिप्ट नेईं, सिद्धी-सादी गल्लबात — एह्यै मैं आं, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 7, 'आवाज़ पसंद आई? तां अगली गल्ल GoCollab पर करने आं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 8, 'हर प्रोडक्ट दे पिच्छै इक कहानी होंदी ऐ — ओह्दे गी आवाज़ देने आस्तै GoCollab पर तैयार आं।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 9, 'थोह्ड़ा निघ, थोह्ड़ा भरोसा — एह्यै मेरी आवाज़ दी पछान ऐ, GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'dogri', 10, 'आओ, तुंदी अगली मुहिम मेरी आवाज़ कन्नै शुरू करिये — GoCollab पर।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 1, 'नमस्ते! एषः मम स्वरः — यथा अस्ति तथैव, अत्र GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 2, 'किञ्चित् शृणुत... एवमेव मम सम्भाषणशैली, GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 3, 'स्वरे आत्मीयता चेत् वचनं साक्षात् हृदयं स्पृशति। मिलामः GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 4, 'कैमरासम्मुखे दर्शनं यथा आवश्यकम्, स्वरः अपि तथैव। एषः मम, GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 5, 'भवतः ब्राण्डस्य वार्ता, मम स्वरेण। आरभामहे GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 6, 'कण्ठस्थीकृतः लेखः न, सहजं सम्भाषणम् — इदमेव मम स्वरूपम्, GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 7, 'स्वरः रोचते किम्? तर्हि अग्रिमा वार्ता GoCollab इत्यत्र भवतु।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 8, 'प्रत्येकस्य वस्तुनः पृष्ठे एका कथा वर्तते — तस्यै स्वरदानाय GoCollab इत्यत्र सज्जता।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 9, 'किञ्चित् स्नेहः, किञ्चित् विश्वासः — एषा एव मम स्वरस्य मुद्रा, GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sanskrit', 10, 'आगच्छन्तु, भवतः आगामी अभियानः मम स्वरेण आरभ्यताम् — GoCollab इत्यत्र।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 1, 'খুরুমজরি! মসি ঐগী খোন্থোক্নি — করিগুম্বা শেমদোকপা লৈতনা, মফমসিদা GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 2, 'খরা তাবিয়ু... ঐ অসুম্না ৱা ঙাংই, GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 3, 'খোন্থোক্তা নুংশিবা লৈরবদি ৱাহৈ অদু থমোয়দা য়ৌই। উনসি GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 4, 'ক্যামেরাগী মাংদা উবা অদুম্না খোন্থোকসু মরুওই। মসি ঐগীনি, GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 5, 'নখোয়গী ব্রান্দকী ৱাফম, ঐগী খোন্থোক্তা। হৌরসি GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 6, 'নিংশিংদুনা থম্বা স্ক্রিপ্ত নত্তে, লাইনা ৱারি শাবা — মসি ঐনি, GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 7, 'খোন্থোক পাম্ব্রা? অদুগা লেমহৌবা ৱারি GoCollab দা ঙাংসি।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 8, 'প্রোদক্ত খুদিংগী মতুংদা ৱারি অমা লৈ — মদুদা খোন্থোক পীনবা GoCollab দা শেম্লে।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 9, 'খরা নুংশিবা, খরা থাজবা — মসি ঐগী খোন্থোকী মসক্নি, GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'manipuri_meitei', 10, 'লাকউ, নখোয়গী মথং অভিযান ঐগী খোন্থোক্তগী হৌরসি — GoCollab দা।', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 1, 'آداب! هيءَ آهي منهنجي آواز — جيئن آهي، تيئن ئي، هتي GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 2, 'ذرا ٻڌو... منهنجي ڳالهائڻ جو انداز اهو ئي آهي، GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 3, 'آواز ۾ اپنائيت هجي ته ڳالهه سڌو دل تائين پهچي ٿي. ملنداسين GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 4, 'ڪئميرا اڳيان نظر اچڻ جيترو ضروري، اوترو ئي آواز به. هيءَ آهي منهنجي، GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 5, 'اوهان جي برانڊ جي ڳالهه، منهنجي آواز ۾. شروع ڪريون GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 6, 'رٽيل اسڪرپٽ نه، سادي سودي ڳالهه ٻولهه — اهو ئي آهيان مان، GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 7, 'آواز پسند آيو؟ ته باقي ڳالهه GoCollab تي ڪريون.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 8, 'هر پراڊڪٽ پٺيان هڪ ڪهاڻي هوندي آهي — ان کي آواز ڏيڻ لاءِ GoCollab تي تيار آهيان.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 9, 'ٿورڙي گرمجوشي، ٿورڙو ڀروسو — اهائي منهنجي آواز جي سڃاڻپ، GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sindhi', 10, 'اچو، اوهان جي ايندڙ مهم منهنجي آواز سان شروع ڪريون — GoCollab تي.', 'active', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("languageSlug", "lineNumber") DO NOTHING;
