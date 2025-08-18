const express = require("express");
const router = require("./routes/router");
const PORT = process.env.PORT || 3000;
const methodOverride = require('method-override');

const app = express();

app.set("view engine", "ejs");
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride('_method'));
app.use("/", router);

app.listen(PORT, (err) => {
	if (err) {
		console.error("Error starting server:", err);
		return;
	}
	console.log(`Server is running on port ${PORT}`);
});
