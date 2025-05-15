const { callGoogleLLM } = require("./googleLLM");
const { uploadToS3 } = require("./s3Uploader");

exports.processImage = async (imageUrl) => {
  const prompt = `이 이미지를 설명해줘: ${imageUrl}`;
  const llmResponse = await callGoogleLLM(prompt);

  const s3Key = `llm-output/${Date.now()}.txt`;
  await uploadToS3(s3Key, llmResponse);

  return llmResponse;
};
