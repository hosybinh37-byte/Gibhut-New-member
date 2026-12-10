import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT || 3000);
const rootDir = path.dirname(fileURLToPath(import.meta.url));
const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

app.use(express.json({ limit: '2mb' }));

function getGemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error('Chưa cấu hình GEMINI_API_KEY trong Secrets hoặc biến môi trường của server.');
  }
  return new GoogleGenAI({ apiKey });
}

function jsonFromModel(text: string): Record<string, any> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Gemini không trả về JSON hợp lệ. Hãy thử lại.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

function sendError(res: Response, error: unknown) {
  const message = error instanceof Error ? error.message : 'Lỗi không xác định khi gọi Gemini.';
  const status = /API key|cấu hình GEMINI_API_KEY/i.test(message) ? 503 : 500;
  res.status(status).json({ error: message });
}

async function generateJson(prompt: string): Promise<Record<string, any>> {
  const ai = getGemini();
  const result = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
      temperature: 0.7,
    },
  });
  const text = result.text;
  if (!text) throw new Error('Gemini trả về phản hồi rỗng. Kiểm tra model, quota hoặc API key.');
  return jsonFromModel(text);
}

function getBibleSummary(bible: any) {
  const characters = Array.isArray(bible?.characters) ? bible.characters : [];
  const locations = Array.isArray(bible?.locations) ? bible.locations : [];
  const props = Array.isArray(bible?.props) ? bible.props : [];
  return {
    project: bible?.identity || {},
    characters: characters.map((c: any) => ({
      id: c.id, name: c.name, age: c.age, role: c.roleLabel,
      face: c.face, hair: c.hairStyle, wardrobe: c.defaultWardrobe,
      personality: c.personality, visualIdentity: c.englishVisualIdentity,
    })),
    locations: locations.map((l: any) => ({
      id: l.id, name: l.name, architecture: l.architecture,
      layout: l.spatialLayout, visualAnchor: l.englishEnvironmentAnchor,
    })),
    props: props.map((p: any) => ({ id: p.id, name: p.name, details: p.shape, state: p.episodeState })),
  };
}

app.get('/api/studio/health', (_req, res) => {
  res.json({
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    model: modelName,
    engineAdapter: {
      primaryEngine: 'GOOGLE_FLOW_VEO',
      secondaryEngine: 'MUSE_FUTURE_ADAPTER',
      googleFlowMode: 'MANUAL_GUIDED_WORKSPACE',
      museStatus: 'NOT_YET_CONFIGURED',
      configured: false,
      veoConfigured: false,
    },
  });
});

app.post('/api/studio/analyze-idea', async (req, res) => {
  try {
    const { idea, targetPlatform, pillar, bible, series } = req.body || {};
    if (typeof idea !== 'string' || !idea.trim()) return res.status(400).json({ error: 'Nhập ý tưởng trước khi phân tích.' });
    const result = await generateJson(`
Bạn là AI Showrunner của Mái Nhà Việt. Phân tích ý tưởng dưới đây và trả về JSON duy nhất.
JSON shape:
{"detectedPillar":"PILLAR_01_FAMILY_LOVE","logline":"","emotionalMessage":"","seriesFit":"","suggestedCharacters":["CHAR-001"],"suggestedLocations":["LOC-001"],"recommendedFormat":"${targetPlatform || 'YOUTUBE_16_9'}","recommendedGenerationMode":"REFERENCE_BASED","coreHook":"","clarifyingQuestions":[],"evaluation":{"emotionalImpact":8,"relatability":8,"storyOriginality":8,"culturalAuthenticity":9,"characterDevelopment":8,"visualPotential":8,"audienceRetention":8,"productionFeasibility":8,"productionDifficulty":"Trung bình","bibleCompatibility":"Tương thích hoàn toàn","approvedForProduction":true}}
Điểm đánh giá là số nguyên 1-10. Chỉ dùng ID nhân vật/địa điểm có trong Bible. Nếu thiếu dữ liệu, nêu câu hỏi, không bịa thay đổi Bible. Ý tưởng: ${idea.trim()}
Trụ cột người dùng chọn: ${pillar || 'chưa chọn'}
Nền tảng: ${targetPlatform || 'YOUTUBE_16_9'}
Series: ${JSON.stringify(series || {})}
Bible được phép làm canon:
${JSON.stringify(getBibleSummary(bible))}
`);
    res.json({
      detectedPillar: result.detectedPillar || pillar || 'PILLAR_01_FAMILY_LOVE',
      logline: result.logline || '', emotionalMessage: result.emotionalMessage || '',
      seriesFit: result.seriesFit || '', suggestedCharacters: result.suggestedCharacters || [],
      suggestedLocations: result.suggestedLocations || [], recommendedFormat: result.recommendedFormat || targetPlatform,
      recommendedGenerationMode: result.recommendedGenerationMode || 'REFERENCE_BASED',
      coreHook: result.coreHook || '', clarifyingQuestions: result.clarifyingQuestions || [],
      evaluation: result.evaluation || {},
      bibleValidation: { valid: true, checkedAt: new Date().toISOString().slice(0, 10), conflicts: [], summary: 'Đã yêu cầu Gemini chỉ dùng dữ liệu Bible được cung cấp; vui lòng rà soát trước khi duyệt.' },
    });
  } catch (error) { sendError(res, error); }
});

app.post('/api/studio/generate-episode', async (req, res) => {
  try {
    const { idea, targetPlatform, pillar, engine, bible, series, nextEpisodeNumber } = req.body || {};
    if (typeof idea !== 'string' || !idea.trim()) return res.status(400).json({ error: 'Nhập ý tưởng tập phim.' });
    const episodeNo = Math.max(1, Number(nextEpisodeNumber) || 1);
    const episodeId = `EP-${String(episodeNo).padStart(3, '0')}`;
    const chars = getBibleSummary(bible).characters;
    const locs = getBibleSummary(bible).locations;
    const props = getBibleSummary(bible).props;
    const generated = await generateJson(`
Bạn là AI Family Animation Studio cho dự án MNV-001, Mái Nhà Việt. Tạo một bản production draft đầy đủ, không tuyên bố đã tạo/render video.
Trả về JSON object với cấu trúc:
{
 "concept":{"episodeTitle":"","logline":"","emotionalMessage":"","conflict":"","desiredOutcome":"","synopsis":"","characterIds":[],"locationIds":[],"propIds":[]},
 "acts":[{"actNumber":1,"actName":"HOOK & SETUP","timeRange":"00:00–00:30","summary":"","emotionalBeat":""}],
 "fullScript":[{"sceneId":"SC001","timeRange":"00:00–00:30","space":"","timeCode":"TIME-04","timeOfDay":"Buổi chiều","action":"","expression":"","dialogue":"","speakerId":"CHAR-001","soundCue":""}],
 "scenes":[{"id":"SC001","act":"ACT 1","durationSec":30,"purpose":"","characterIds":[],"locationId":"LOC-001","timeCode":"TIME-04","action":"","emotion":"","cameraAngle":"","lighting":"","audioCue":"","prevLink":"","nextLink":""}],
 "shots":[{"sceneId":"SC001","durationSec":7,"characterIds":[],"locationId":"LOC-001","propIds":[],"timeCode":"TIME-04","actionSummary":"","facialExpression":"","dialogueLine":"","voiceOverLine":"","speakerId":"CHAR-001","backgroundSound":"","soundEffects":"","musicCue":"","transition":"Hard Cut","continuityNotes":"","veoPrompt":{"sceneGoal":"","characterIdentity":"","characterAppearance":"","wardrobeInstruction":"","referenceAssetsInstruction":"","environment":"","timeAndLighting":"","cameraFraming":"","cameraMovement":"","characterAction":"","facialExpression":"","objectInteraction":"","environmentalMotion":"","audioInstructions":"","dialogueOrVOInstruction":"","continuityRequirements":"","negativeConstraints":""}}],
 "audioPlan":[{"sceneId":"SC001","shotId":"SH001","category":"AMBIENT","speakerOrSource":"","content":"","audioSource":"POST_PRODUCTION"}],
 "publishingPackages":[{"platform":"YOUTUBE_16_9","aspectRatio":"16:9","title":"","hook":"","description":"","keywords":[],"subtitleStrategy":"","reframeNote":"","repurposeVariants":[]}]
}
Yêu cầu: Ngôn ngữ tiếng Việt tự nhiên; kịch bản 3 phút theo 3 hồi; sản xuất khoảng 23-26 shot, mỗi shot 6-8 giây, các cảnh cộng khoảng 180 giây; ID scene SC001..., shot order theo mảng. Mỗi shot prompt tiếng Anh độc lập, đầy đủ visual style 2D hand-drawn Vietnamese nostalgic animation, character appearance/wardrobe lấy đúng canon dưới đây, bối cảnh Việt Nam, action, camera, light, continuity và negative constraints. Không dùng tham chiếu 