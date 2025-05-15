const axios = require("axios");

exports.callGoogleLLM = async (prompt) => {
  const apiKey = process.env.GEMINI_API_KEY;
  const endpoint =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";

  const res = await axios.post(
    `${endpoint}?key=${apiKey}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
    },
    {
      headers: {
        "Content-Type": "application/json",
      },
    }
  );

  return res.data.candidates?.[0]?.content?.parts?.[0]?.text || "No response";
};
