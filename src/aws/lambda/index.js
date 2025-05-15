const { processImage } = require("./modules/processImage");

exports.handler = async (event) => {
  try {
    const imageUrl = event.imageUrl;
    if (!imageUrl) throw new Error("Missing imageUrl");

    const fileUrl = await processImage(imageUrl);

    return {
      statusCode: 200,
      body: JSON.stringify({ url: fileUrl }),
    };
  } catch (error) {
    console.error("❌ Error:", error);

    return {
      statusCode: 500,
      body: JSON.stringify({
        error: error?.response?.status
          ? `LLM 요청 실패 (${error.response.status} ${error.response.statusText})`
          : error.message || "알 수 없는 오류 발생",
      }),
    };
  }
};
