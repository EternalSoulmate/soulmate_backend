require("dotenv").config();
const { handler } = require("./index");

(async () => {
  const response = await handler({
    imageUrl:
      "https://buket-soulmate.s3.ap-northeast-2.amazonaws.com/videos/sample.jpg",
  });

  console.log("Lambda Response:", response);
})();
