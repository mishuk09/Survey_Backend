const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
const multer = require("multer");
const { v2: cloudinary } = require("cloudinary");
const { CloudinaryStorage } = require("multer-storage-cloudinary");
require("dotenv").config(); // Load environment variables

const app = express();
app.use(express.json());

// ✅ CORS with specific allowed origins
const allowedOrigins = [
    "http://localhost:3000",
    "http://localhost:3001",
    "https://mishukinfo.com",
    "https://powderblue-goldfinch-362369.hostingersite.com"
];


app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error("Not allowed by CORS"));
        }
    },
    methods: ["GET", "POST"],
    credentials: true
}));

// ✅ MongoDB Connection
mongoose.connect(process.env.MONGO_URI)
    .then(() => console.log("✅ MongoDB connected"))
    .catch(err => console.error("❌ MongoDB connection error:", err));

// ✅ Cloudinary Configuration
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
});

// ✅ Cloudinary Storage Setup
const storage = new CloudinaryStorage({
    cloudinary: cloudinary,
    params: {
        folder: "survey_uploads",
        allowed_formats: ["jpg", "png", "jpeg", "pdf"],
        transformation: [{ width: 800, height: 800, crop: "limit" }]
    }
});

const upload = multer({ storage });

// ✅ Mongoose Schema
const surveySchema = new mongoose.Schema({
    demographics: Object,
    awareness: Object,
    readiness: Object,
    textAnswers: Object,
    images: [String]
});

const Survey = mongoose.model("Survey", surveySchema);

// ✅ Post Survey Schema for the `postsurvey` collection
const postSurveySchema = new mongoose.Schema({
    demographics: mongoose.Schema.Types.Mixed,
    knowledgeUnderstanding: [Number],
    perceivedUsefulness: [Number],
    trustInAI: [Number],
    adoptionIntention: [Number],
    futureOfAI: [Number],
    overallEvaluation: [Number],
    textAnswers: mongoose.Schema.Types.Mixed,
    submittedAt: Date
}, {
    collection: "postsurvey"
});

const PostSurvey = mongoose.model("PostSurvey", postSurveySchema, "postsurvey");

// ✅ AI for Sustainable Fertilizer Processing survey (`aisurvey` collection)
// Rating sections (B–G): title and number of 1–5 statements in each
const AI_SURVEY_SECTIONS = {
    B: { title: "Knowledge & Understanding", count: 4 },
    C: { title: "Perceived Usefulness", count: 5 },
    D: { title: "Trust in AI", count: 4 },
    E: { title: "Adoption Intention", count: 3 },
    F: { title: "Future of AI in Agriculture", count: 3 },
    G: { title: "Overall Evaluation", count: 3 }
};
const AI_SURVEY_DEMOGRAPHICS = ["name", "email", "age", "gender", "education", "farmingType", "farmSize", "experience", "aiUnderstanding"];

const aiSurveySchema = new mongoose.Schema({
    demographics: {
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        designation: String,
        age: { type: String, required: true },
        gender: { type: String, required: true },
        education: { type: String, required: true },
        farmingType: { type: String, required: true },
        farmSize: { type: String, required: true },
        experience: { type: String, required: true },
        aiUnderstanding: { type: String, required: true }
    },
    ratings: [{
        _id: false,
        section: String,
        title: String,
        answers: [{
            _id: false,
            statement: String,
            rating: Number
        }]
    }],
    openEnded: {
        q1: { type: String, required: true },
        q2: { type: String, required: true },
        q3: { type: String, required: true }
    },
    createdAt: { type: Date, default: Date.now }
}, {
    collection: "aisurvey"
});

const AiSurvey = mongoose.model("AiSurvey", aiSurveySchema, "aisurvey");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isNonEmptyString = (v) => typeof v === "string" && v.trim().length > 0;

function validateAiSurvey(body) {
    const errors = [];
    const { demographics, ratings, openEnded } = body || {};

    if (!demographics || typeof demographics !== "object") {
        errors.push("demographics is required");
    } else {
        AI_SURVEY_DEMOGRAPHICS.forEach((key) => {
            if (!isNonEmptyString(demographics[key])) errors.push(`demographics.${key} is required`);
        });
        if (isNonEmptyString(demographics.email) && !EMAIL_PATTERN.test(demographics.email.trim())) {
            errors.push("demographics.email must be a valid email address");
        }
        if (demographics.designation !== undefined && typeof demographics.designation !== "string") {
            errors.push("demographics.designation must be a string");
        }
    }

    const sectionIds = Object.keys(AI_SURVEY_SECTIONS);
    if (!Array.isArray(ratings) || ratings.length !== sectionIds.length) {
        errors.push(`ratings must be an array of ${sectionIds.length} sections (${sectionIds.join(", ")})`);
    } else {
        const seen = ratings.map((r) => r && r.section);
        sectionIds.forEach((id) => {
            if (seen.filter((s) => s === id).length !== 1) errors.push(`ratings must contain section ${id} exactly once`);
        });
        ratings.forEach((r, i) => {
            const def = r && AI_SURVEY_SECTIONS[r.section];
            if (!def) return errors.push(`ratings[${i}].section must be one of ${sectionIds.join(", ")}`);
            if (!Array.isArray(r.answers) || r.answers.length !== def.count) {
                return errors.push(`ratings section ${r.section} must have ${def.count} answers`);
            }
            r.answers.forEach((a, j) => {
                if (!a || !isNonEmptyString(a.statement)) errors.push(`ratings section ${r.section} answer ${j + 1}: statement is required`);
                if (!a || !Number.isInteger(a.rating) || a.rating < 1 || a.rating > 5) {
                    errors.push(`ratings section ${r.section} answer ${j + 1}: rating must be a whole number from 1 to 5`);
                }
            });
        });
    }

    if (!openEnded || typeof openEnded !== "object") {
        errors.push("openEnded is required");
    } else {
        ["q1", "q2", "q3"].forEach((key) => {
            if (!isNonEmptyString(openEnded[key])) errors.push(`openEnded.${key} is required`);
        });
    }

    return errors;
}

// ✅ Submit AI Survey
app.post("/api/ai-survey", async (req, res) => {
    const errors = validateAiSurvey(req.body);
    if (errors.length) {
        return res.status(400).json({ message: "Invalid survey data.", errors });
    }

    try {
        const { demographics, ratings, openEnded } = req.body;
        const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, typeof obj[k] === "string" ? obj[k].trim() : obj[k]]));

        const saved = await AiSurvey.create({
            demographics: {
                ...pick(demographics, ["designation", ...AI_SURVEY_DEMOGRAPHICS]),
                email: demographics.email.trim().toLowerCase()
            },
            // Store sections in B–G order with the official title
            ratings: Object.keys(AI_SURVEY_SECTIONS).map((id) => {
                const r = ratings.find((x) => x.section === id);
                return {
                    section: id,
                    title: AI_SURVEY_SECTIONS[id].title,
                    answers: r.answers.map((a) => ({ statement: a.statement.trim(), rating: a.rating }))
                };
            }),
            openEnded: pick(openEnded, ["q1", "q2", "q3"])
        });

        res.status(201).json({ message: "AI survey saved successfully!", id: saved._id });
    } catch (error) {
        console.error("AI survey save error:", error);
        res.status(500).json({ message: "Failed to save AI survey." });
    }
});

// ✅ Get All AI Surveys (newest first)
app.get("/get/ai-survey", async (req, res) => {
    try {
        const surveys = await AiSurvey.find().sort({ createdAt: -1 });
        res.status(200).json(surveys);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Failed to fetch AI surveys." });
    }
});

// ✅ Get All Surveys
app.get("/get/surveys", async (req, res) => {
    try {
        const surveys = await Survey.find();
        res.status(200).json(surveys);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Failed to fetch surveys." });
    }
});

// ✅ Get All Post Surveys
app.get("/get/postsurveys", async (req, res) => {
    try {
        const surveys = await PostSurvey.find();
        res.status(200).json(surveys);
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Failed to fetch post surveys." });
    }
});

// ✅ Submit Survey with Images
app.post("/api/survey", upload.array("images", 5), async (req, res) => {
    try {
        const imageUrls = req.files?.map(file => file.path) || [];
        const { demographics, awareness, readiness, textAnswers } = req.body;

        const newSurvey = new Survey({
            demographics: JSON.parse(demographics),
            awareness: JSON.parse(awareness),
            readiness: JSON.parse(readiness),
            textAnswers: JSON.parse(textAnswers),
            images: imageUrls
        });

        await newSurvey.save();
        res.status(201).json({ message: "Survey with files saved successfully!" });
    } catch (error) {
        console.error("Survey upload error:", error);
        res.status(500).json({ message: "Failed to save survey with images." });
    }
});

// ✅ Start Server
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
