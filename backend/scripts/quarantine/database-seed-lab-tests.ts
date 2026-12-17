import '../backend/node_modules/dotenv/config';
import { PrismaClient } from '../backend/node_modules/.prisma/client';

const prisma = new PrismaClient();

const labData = {
  categories: [
    {
      category: "Lipid Profile",
      tests: [
        { code: "CHOL", test_name: "Total Cholesterol", normal_reference_range: "< 200 Desirable", unit: "mg/dL" },
        { code: "TG", test_name: "Triglycerides", normal_reference_range: "< 150", unit: "mg/dL" },
        { code: "HDL", test_name: "High Density Lipoprotein", normal_reference_range: "M >40 | F >50", unit: "mg/dL" },
        { code: "LDL", test_name: "Low Density Lipoprotein", normal_reference_range: "< 100 Optimal", unit: "mg/dL" },
        { code: "VLDL", test_name: "Very Low Density Lipoprotein", normal_reference_range: "5 - 40", unit: "mg/dL" },
        { code: "TC/HDL", test_name: "Total Chol / HDL Ratio", normal_reference_range: "< 4.5", unit: "Ratio" }
      ]
    },
    {
      category: "Liver Function Test (LFT)",
      tests: [
        { code: "BIL-T", test_name: "Bilirubin Total", normal_reference_range: "0.2 - 1.2", unit: "mg/dL" },
        { code: "BIL-D", test_name: "Bilirubin Direct", normal_reference_range: "0.0 - 0.3", unit: "mg/dL" },
        { code: "BIL-I", test_name: "Bilirubin Indirect", normal_reference_range: "0.1 - 0.9", unit: "mg/dL" },
        { code: "SGOT", test_name: "SGOT / AST", normal_reference_range: "5 - 40", unit: "U/L" },
        { code: "SGPT", test_name: "SGPT / ALT", normal_reference_range: "5 - 40", unit: "U/L" },
        { code: "ALP", test_name: "Alkaline Phosphatase", normal_reference_range: "44 - 147", unit: "U/L" },
        { code: "GGT", test_name: "Gamma Glutamyl Transferase", normal_reference_range: "M: 9-48 | F: 7-32", unit: "U/L" },
        { code: "TP", test_name: "Total Protein", normal_reference_range: "6.0 - 8.3", unit: "g/dL" },
        { code: "ALB", test_name: "Albumin", normal_reference_range: "3.5 - 5.0", unit: "g/dL" },
        { code: "GLO", test_name: "Globulin", normal_reference_range: "2.0 - 3.5", unit: "g/dL" },
        { code: "A/G", test_name: "Albumin / Globulin Ratio", normal_reference_range: "1.0 - 2.0", unit: "Ratio" }
      ]
    },
    {
      category: "Kidney Function Test (KFT)",
      tests: [
        { code: "UREA", test_name: "Blood Urea", normal_reference_range: "15 - 40", unit: "mg/dL" },
        { code: "BUN", test_name: "Blood Urea Nitrogen", normal_reference_range: "7 - 20", unit: "mg/dL" },
        { code: "CREAT", test_name: "Serum Creatinine", normal_reference_range: "M: 0.7-1.3 | F: 0.6-1.1", unit: "mg/dL" },
        { code: "URIC", test_name: "Uric Acid", normal_reference_range: "M: 3.5-7.2 | F: 2.6-6.0", unit: "mg/dL" },
        { code: "eGFR", test_name: "Estimated GFR", normal_reference_range: "> 90 Normal", unit: "mL/min" }
      ]
    },
    {
      category: "Sugar Profile",
      tests: [
        { code: "FBS", test_name: "Fasting Blood Sugar", normal_reference_range: "70 - 100", unit: "mg/dL" },
        { code: "FUS", test_name: "Fasting Urine Sugar", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "RBS", test_name: "Random Blood Sugar", normal_reference_range: "70 - 140", unit: "mg/dL" },
        { code: "PPBS", test_name: "Post Prandial Blood Sugar", normal_reference_range: "70 - 140", unit: "mg/dL" },
        { code: "PPUS", test_name: "Post Prandial Urine Sugar", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "HBA1C", test_name: "Glycated Haemoglobin", normal_reference_range: "4.0 - 5.6", unit: "%" },
        { code: "GTT", test_name: "Glucose Tolerance Test", normal_reference_range: "< 140 (2hr)", unit: "mg/dL" }
      ]
    },
    {
      category: "Electrolyte + Minerals",
      tests: [
        { code: "Na+", test_name: "Sodium", normal_reference_range: "135 - 145", unit: "mEq/L" },
        { code: "K+", test_name: "Potassium", normal_reference_range: "3.5 - 5.5", unit: "mEq/L" },
        { code: "Cl-", test_name: "Chloride", normal_reference_range: "98 - 106", unit: "mEq/L" },
        { code: "HCO3", test_name: "Bicarbonate", normal_reference_range: "22 - 28", unit: "mEq/L" },
        { code: "CAL", test_name: "Calcium Total", normal_reference_range: "8.5 - 10.5", unit: "mg/dL" },
        { code: "PHOS", test_name: "Phosphorus", normal_reference_range: "2.5 - 4.5", unit: "mg/dL" },
        { code: "MAG", test_name: "Magnesium", normal_reference_range: "1.7 - 2.2", unit: "mg/dL" },
        { code: "ICAL", test_name: "Ionised Calcium", normal_reference_range: "4.6 - 5.3", unit: "mg/dL" }
      ]
    },
    {
      category: "CBC - Complete Blood Count - Part 1",
      tests: [
        { code: "HB", test_name: "Haemoglobin", normal_reference_range: "M: 13-17 | F: 12-15.5", unit: "g/dL" },
        { code: "RBC", test_name: "Red Blood Cell Count", normal_reference_range: "M: 4.5-5.5 | F: 3.8-4.8", unit: "mill/uL" },
        { code: "WBC / TLC", test_name: "Total Leucocyte Count", normal_reference_range: "4.0 - 11.0", unit: "thou/uL" },
        { code: "PLT", test_name: "Platelet Count", normal_reference_range: "1.5 - 4.5 Lakh", unit: "/uL" },
        { code: "PCV / HCT", test_name: "Packed Cell Volume", normal_reference_range: "M: 40-50 | F: 36-46", unit: "%" },
        { code: "MCV", test_name: "Mean Corpuscular Volume", normal_reference_range: "80 - 100", unit: "fL" },
        { code: "MCH", test_name: "Mean Corpuscular Hb", normal_reference_range: "27 - 32", unit: "pg" },
        { code: "MCHC", test_name: "Mean Corpuscular Hb Conc.", normal_reference_range: "32 - 36", unit: "g/dL" },
        { code: "RDW-CV", test_name: "Red Cell Distribution Width", normal_reference_range: "11.5 - 14.5", unit: "%" },
        { code: "RDW-SD", test_name: "RDW - Standard Deviation", normal_reference_range: "39 - 46", unit: "fL" },
        { code: "MPV", test_name: "Mean Platelet Volume", normal_reference_range: "7.5 - 11.5", unit: "fL" },
        { code: "PDW", test_name: "Platelet Distribution Width", normal_reference_range: "9.0 - 17.0", unit: "fL" },
        { code: "PCT", test_name: "Plateletcrit", normal_reference_range: "0.15 - 0.35", unit: "%" },
        { code: "ESR", test_name: "Erythrocyte Sedimentation Rate", normal_reference_range: "M: 0-15 | F: 0-20", unit: "mm/hr" }
      ]
    },
    {
      category: "CBC - Differential Count",
      tests: [
        { code: "NEUT %", test_name: "Neutrophils %", normal_reference_range: "40 - 70", unit: "%" },
        { code: "LYMPH %", test_name: "Lymphocytes %", normal_reference_range: "20 - 40", unit: "%" },
        { code: "MONO %", test_name: "Monocytes %", normal_reference_range: "2 - 8", unit: "%" },
        { code: "EOS %", test_name: "Eosinophils %", normal_reference_range: "1 - 6", unit: "%" },
        { code: "BASO %", test_name: "Basophils %", normal_reference_range: "0 - 1", unit: "%" },
        { code: "NEUT #", test_name: "Neutrophils Absolute", normal_reference_range: "2.0 - 7.0", unit: "thou/uL" },
        { code: "LYMPH #", test_name: "Lymphocytes Absolute", normal_reference_range: "1.0 - 3.0", unit: "thou/uL" },
        { code: "MONO #", test_name: "Monocytes Absolute", normal_reference_range: "0.2 - 1.0", unit: "thou/uL" },
        { code: "EOS #", test_name: "Eosinophils Absolute", normal_reference_range: "0.02 - 0.50", unit: "thou/uL" },
        { code: "BASO #", test_name: "Basophils Absolute", normal_reference_range: "0.0 - 0.10", unit: "thou/uL" },
        { code: "AEC", test_name: "Absolute Eosinophil Count", normal_reference_range: "40 - 440", unit: "/uL" },
        { code: "PS / PBS", test_name: "Peripheral Smear", normal_reference_range: "Normal Study", unit: "-" }
      ]
    },
    {
      category: "Urine Routine - Physical",
      tests: [
        { code: "U-COL", test_name: "Colour", normal_reference_range: "Pale Yellow to Amber", unit: "-" },
        { code: "U-APP", test_name: "Appearance", normal_reference_range: "Clear", unit: "-" },
        { code: "U-SG", test_name: "Specific Gravity", normal_reference_range: "1.005 - 1.030", unit: "-" },
        { code: "U-PH", test_name: "pH", normal_reference_range: "4.6 - 8.0", unit: "-" }
      ]
    },
    {
      category: "Urine Routine - Blood + Sugar + Albumin",
      tests: [
        { code: "U-BLD", test_name: "Urine Blood", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "U-SUGAR", test_name: "Urine Sugar / Glucose", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "U-FUS", test_name: "Fasting Urine Sugar", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "U-PPUS", test_name: "PP Urine Sugar", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "U-ALB", test_name: "Urine Albumin / Protein", normal_reference_range: "Negative / Nil", unit: "-" },
        { code: "U-KET", test_name: "Ketone Bodies", normal_reference_range: "Negative", unit: "-" },
        { code: "U-BIL", test_name: "Bilirubin", normal_reference_range: "Negative", unit: "-" },
        { code: "U-NIT", test_name: "Nitrite", normal_reference_range: "Negative", unit: "-" },
        { code: "U-LEU", test_name: "Leucocyte Esterase", normal_reference_range: "Negative", unit: "-" }
      ]
    },
    {
      category: "Urine Routine - Microscopy",
      tests: [
        { code: "U-PUS", test_name: "Pus Cells / WBC", normal_reference_range: "0 - 5", unit: "/hpf" },
        { code: "U-RBC", test_name: "RBC", normal_reference_range: "0 - 2", unit: "/hpf" },
        { code: "U-EPI", test_name: "Epithelial Cells", normal_reference_range: "Few / 0 - 5", unit: "/hpf" },
        { code: "U-CAST", test_name: "Casts", normal_reference_range: "Nil / Absent", unit: "-" },
        { code: "U-CRY", test_name: "Crystals", normal_reference_range: "Nil / Absent", unit: "-" },
        { code: "U-BACT", test_name: "Bacteria", normal_reference_range: "Nil / Absent", unit: "-" },
        { code: "U-YEAST", test_name: "Yeast Cells", normal_reference_range: "Nil / Absent", unit: "-" },
        { code: "U-MUC", test_name: "Mucus", normal_reference_range: "Nil / Absent", unit: "-" }
      ]
    },
    {
      category: "Thyroid + Hormone Profile",
      tests: [
        { code: "T3", test_name: "Triiodothyronine Total", normal_reference_range: "80 - 200", unit: "ng/dL" },
        { code: "T4", test_name: "Thyroxine Total", normal_reference_range: "5.0 - 12.0", unit: "ug/dL" },
        { code: "TSH", test_name: "Thyroid Stimulating Hormone", normal_reference_range: "0.4 - 4.5", unit: "uIU/mL" },
        { code: "FT3", test_name: "Free T3", normal_reference_range: "2.0 - 4.4", unit: "pg/mL" },
        { code: "FT4", test_name: "Free T4", normal_reference_range: "0.9 - 1.7", unit: "ng/dL" },
        { code: "BHCG", test_name: "Beta HCG - Pregnancy", normal_reference_range: "< 5 Non-Pregnant", unit: "mIU/mL" },
        { code: "PROL", test_name: "Prolactin", normal_reference_range: "F: 4-23 | M: 3-15", unit: "ng/mL" },
        { code: "FSH", test_name: "Follicle Stimulating Hormone", normal_reference_range: "F: 3-10 | M: 1-10", unit: "mIU/mL" },
        { code: "LH", test_name: "Luteinizing Hormone", normal_reference_range: "F: 2-12 | M: 1-9", unit: "mIU/mL" },
        { code: "TESTO", test_name: "Testosterone Total", normal_reference_range: "M: 300-1000 | F: 15-70", unit: "ng/dL" }
      ]
    },
    {
      category: "Serology / Infection Profile",
      tests: [
        { code: "HIV", test_name: "HIV I & II", normal_reference_range: "Non-Reactive", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "HBSAG", test_name: "Hepatitis B Surface Antigen", normal_reference_range: "Non-Reactive", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "HCV", test_name: "Hepatitis C Virus", normal_reference_range: "Non-Reactive", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "VDRL", test_name: "VDRL / Syphilis", normal_reference_range: "Non-Reactive", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "DENGUE", test_name: "Dengue NS1 / IgG / IgM", normal_reference_range: "Negative", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "MALARIA", test_name: "Malaria Antigen Pv / Pf", normal_reference_range: "Negative", unit: "", result_or_meaning: "Neg / Pos" },
        { code: "WIDAL", test_name: "Widal - Typhoid", normal_reference_range: "< 1:80", unit: "", result_or_meaning: "Titre" },
        { code: "CRP", test_name: "C-Reactive Protein", normal_reference_range: "< 5.0", unit: "mg/L" },
        { code: "ASO", test_name: "ASO Titre", normal_reference_range: "< 200", unit: "IU/mL" },
        { code: "RA", test_name: "Rheumatoid Factor RA", normal_reference_range: "< 14", unit: "IU/mL" },
        { code: "KOH", test_name: "KOH Mount - Fungus", normal_reference_range: "No Fungal Elements", unit: "-" },
        { code: "COVID", test_name: "COVID RT-PCR / Antigen", normal_reference_range: "Negative", unit: "", result_or_meaning: "Neg / Pos" }
      ]
    },
    {
      category: "Coagulation",
      tests: [
        { code: "BT", test_name: "Bleeding Time", normal_reference_range: "2 - 7", unit: "min" },
        { code: "CT", test_name: "Clotting Time", normal_reference_range: "5 - 10", unit: "min" },
        { code: "PT", test_name: "Prothrombin Time", normal_reference_range: "11 - 13.5", unit: "sec" },
        { code: "INR", test_name: "INR", normal_reference_range: "0.8 - 1.2", unit: "-" },
        { code: "APTT", test_name: "APTT", normal_reference_range: "30 - 40", unit: "sec" }
      ]
    },
    {
      category: "Stool Routine (Page 11)",
      tests: [
        { code: "STOOL-R", test_name: "Stool Routine", normal_reference_range: "Normal", unit: "-" },
        { code: "STOOL-OVA", test_name: "Ova / Cyst", normal_reference_range: "Absent", unit: "-" },
        { code: "STOOL-OB", test_name: "Occult Blood", normal_reference_range: "Negative", unit: "-" },
        { code: "STOOL-C/S", test_name: "Stool Culture", normal_reference_range: "No Growth", unit: "-" }
      ]
    },
    {
      category: "Semen Analysis",
      tests: [
        { code: "SEMEN", test_name: "Semen Analysis", normal_reference_range: "See Report", unit: "-" },
        { code: "SPERM", test_name: "Sperm Count", normal_reference_range: "> 15 Million / mL", unit: "mill/mL" }
      ]
    },
    {
      category: "Vitamin + Cardiac + Enzyme",
      tests: [
        { code: "VITD", test_name: "Vitamin D Total", normal_reference_range: "30 - 100", unit: "ng/mL" },
        { code: "B12", test_name: "Vitamin B12", normal_reference_range: "200 - 900", unit: "pg/mL" },
        { code: "FOL", test_name: "Folic Acid", normal_reference_range: "3.0 - 17.0", unit: "ng/mL" },
        { code: "FERR", test_name: "Ferritin", normal_reference_range: "M: 30-400 | F: 13-150", unit: "ng/mL" },
        { code: "IRON", test_name: "Serum Iron", normal_reference_range: "M: 65-175 | F: 50-170", unit: "ug/dL" },
        { code: "TIBC", test_name: "Total Iron Binding Capacity", normal_reference_range: "250 - 450", unit: "ug/dL" },
        { code: "AMY", test_name: "Amylase", normal_reference_range: "30 - 110", unit: "U/L" },
        { code: "LIP", test_name: "Lipase", normal_reference_range: "0 - 160", unit: "U/L" },
        { code: "CPK", test_name: "CPK / CK Total", normal_reference_range: "M: 39-308 | F: 26-192", unit: "U/L" },
        { code: "CKMB", test_name: "CK-MB", normal_reference_range: "0 - 25", unit: "U/L" },
        { code: "TROP-I", test_name: "Troponin I", normal_reference_range: "< 0.04", unit: "ng/mL" },
        { code: "LDH", test_name: "LDH", normal_reference_range: "140 - 280", unit: "U/L" }
      ]
    },
    {
      category: "Blood Group - ABO / Rh",
      tests: [
        { code: "ABO", test_name: "ABO Blood Group", normal_reference_range: "A / B / AB / O", unit: "", sample: "EDTA Blood" },
        { code: "Rh", test_name: "Rh Factor - D Antigen", normal_reference_range: "Positive / Negative", unit: "", sample: "EDTA Blood" },
        { code: "BG", test_name: "Blood Group ABO + Rh", normal_reference_range: "A+ / A- / B+ / B- / AB+ / AB- / O+ / O-", unit: "", sample: "EDTA Blood" },
        { code: "DU", test_name: "Du Test / Weak D", normal_reference_range: "Positive / Negative", unit: "", sample: "EDTA Blood" },
        { code: "CROSS", test_name: "Cross Match", normal_reference_range: "Compatible / Incompatible", unit: "", sample: "EDTA Blood" },
        { code: "ICT", test_name: "Indirect Coombs Test", normal_reference_range: "Negative / Positive", unit: "", sample: "Serum" },
        { code: "DCT", test_name: "Direct Coombs Test", normal_reference_range: "Negative / Positive", unit: "", sample: "EDTA Blood" }
      ]
    },
    {
      category: "Weil Felix Test - Welfelix",
      tests: [
        { code: "WF", test_name: "Weil Felix Test", normal_reference_range: "Negative / < 1:80", unit: "", result_or_meaning: "Typhus Check" },
        { code: "OX19", test_name: "Proteus OX19", normal_reference_range: "< 1:80", unit: "", result_or_meaning: "Epidemic Typhus" },
        { code: "OX2", test_name: "Proteus OX2", normal_reference_range: "< 1:80", unit: "", result_or_meaning: "Spotted Fever" },
        { code: "OXK", test_name: "Proteus OXK", normal_reference_range: "< 1:80", unit: "", result_or_meaning: "Scrub Typhus" },
        { code: "OX19-T", test_name: "OX19 Titre", normal_reference_range: "1:80 = Borderline", unit: "", result_or_meaning: "1:160+ = Positive" },
        { code: "OX2-T", test_name: "OX2 Titre", normal_reference_range: "1:80 = Borderline", unit: "", result_or_meaning: "1:160+ = Positive" },
        { code: "OXK-T", test_name: "OXK Titre", normal_reference_range: "1:80 = Borderline", unit: "", result_or_meaning: "1:160+ = Positive" }
      ]
    },
    {
      category: "Stool Routine - Physical",
      tests: [
        { code: "S-COL", test_name: "Colour", normal_reference_range: "Brown", unit: "-" },
        { code: "S-CONS", test_name: "Consistency", normal_reference_range: "Formed / Semi-solid", unit: "-" },
        { code: "S-MUC", test_name: "Mucus", normal_reference_range: "Absent", unit: "-" },
        { code: "S-BLD", test_name: "Blood", normal_reference_range: "Absent", unit: "-" }
      ]
    },
    {
      category: "Stool Routine - Chemical",
      tests: [
        { code: "S-OB", test_name: "Occult Blood", normal_reference_range: "Negative", unit: "-" },
        { code: "S-PH", test_name: "pH", normal_reference_range: "6.0 - 7.5", unit: "-" },
        { code: "S-RED", test_name: "Reducing Substance", normal_reference_range: "Negative", unit: "-" }
      ]
    },
    {
      category: "Stool Routine - Microscopy",
      tests: [
        { code: "S-PUS", test_name: "Pus Cells", normal_reference_range: "0 - 2", unit: "/hpf" },
        { code: "S-RBC", test_name: "RBC", normal_reference_range: "0 - 2", unit: "/hpf" },
        { code: "S-OVA", test_name: "Ova / Eggs", normal_reference_range: "Absent", unit: "-" },
        { code: "S-CYST", test_name: "Cyst", normal_reference_range: "Absent", unit: "-" },
        { code: "S-LARVA", test_name: "Larva / Worm", normal_reference_range: "Absent", unit: "-" },
        { code: "S-YEAST", test_name: "Yeast Cells", normal_reference_range: "Absent", unit: "-" },
        { code: "S-FAT", test_name: "Fat Globules", normal_reference_range: "Few", unit: "-" },
        { code: "S-VEG", test_name: "Vegetable Cells", normal_reference_range: "Few", unit: "-" },
        { code: "S-C/S", test_name: "Stool Culture", normal_reference_range: "No Growth", unit: "-" }
      ]
    }
  ]
};

// Helper functions
function parseRange(rangeStr: string): { min: number | null; max: number | null; isQualitative: boolean; referenceRange: string } {
  const str = rangeStr.trim();
  
  // Qualitative ranges (text-based, not numeric)
  const qualitativeKeywords = ['Negative', 'Non-Reactive', 'Absent', 'Nil', 'No Growth', 'No Fungal Elements', 'Compatible', 'Incompatible', 'Positive', 'Borderline', 'See Report', 'Normal Study'];
  const isQualitative = qualitativeKeywords.some(kw => str.toLowerCase().includes(kw.toLowerCase())) && !str.match(/^[<>]/);
  
  if (isQualitative) {
    return { min: null, max: null, isQualitative: true, referenceRange: str };
  }
  
  // Handle "< X" or "> X" (including with trailing text like "< 140 (2hr)")
  const lessMatch = str.match(/^<\s*([\d.]+)/);
  if (lessMatch) {
    return { min: null, max: parseFloat(lessMatch[1]), isQualitative: false, referenceRange: str };
  }
  
  const greaterMatch = str.match(/^>\s*([\d.]+)/);
  if (greaterMatch) {
    return { min: parseFloat(greaterMatch[1]), max: null, isQualitative: false, referenceRange: str };
  }
  
  // Handle "X - Y" format
  const rangeMatch = str.match(/^([\d.]+)\s*-\s*([\d.]+)/);
  if (rangeMatch) {
    return { min: parseFloat(rangeMatch[1]), max: parseFloat(rangeMatch[2]), isQualitative: false, referenceRange: str };
  }
  
  // Fallback
  return { min: null, max: null, isQualitative: true, referenceRange: str };
}

function parseGenderSpecificRange(rangeStr: string): { maleMin: number | null; maleMax: number | null; femaleMin: number | null; femaleMax: number | null; referenceRange: string } {
  const str = rangeStr.trim();
  
  // Handle "M: X-Y | F: A-B" format
  const maleRangeMatch = str.match(/M:\s*([\d.]+)\s*-\s*([\d.]+)/i);
  const femaleRangeMatch = str.match(/F:\s*([\d.]+)\s*-\s*([\d.]+)/i);
  
  // Handle "M >X | F >Y" format
  const maleGreaterMatch = str.match(/M\s*>\s*([\d.]+)/i);
  const femaleGreaterMatch = str.match(/F\s*>\s*([\d.]+)/i);
  
  // Handle "M <X | F <Y" format
  const maleLessMatch = str.match(/M\s*<\s*([\d.]+)/i);
  const femaleLessMatch = str.match(/F\s*<\s*([\d.]+)/i);
  
  let maleMin = maleRangeMatch ? parseFloat(maleRangeMatch[1]) : (maleGreaterMatch ? parseFloat(maleGreaterMatch[1]) : null);
  let maleMax = maleRangeMatch ? parseFloat(maleRangeMatch[2]) : (maleLessMatch ? parseFloat(maleLessMatch[1]) : null);
  let femaleMin = femaleRangeMatch ? parseFloat(femaleRangeMatch[1]) : (femaleGreaterMatch ? parseFloat(femaleGreaterMatch[1]) : null);
  let femaleMax = femaleRangeMatch ? parseFloat(femaleRangeMatch[2]) : (femaleLessMatch ? parseFloat(femaleLessMatch[1]) : null);
  
  return {
    maleMin,
    maleMax,
    femaleMin,
    femaleMax,
    referenceRange: str
  };
}

function generateCategoryCode(name: string): string {
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .substring(0, 30);
}

async function main() {
  console.log('Seeding Lab Categories and Tests...');
  
  // Get admin user for audit
  const adminUser = await prisma.user.findUnique({ where: { username: 'admin01' } });
  const adminId = adminUser?.id;
  
  for (const catData of labData.categories) {
    const catCode = generateCategoryCode(catData.category);
    
    // Upsert category
    const category = await prisma.labCategory.upsert({
      where: { code: catCode },
      update: { name: catData.category },
      create: {
        code: catCode,
        name: catData.category,
        description: `Auto-seeded from lab test catalogue: ${catData.category}`
      }
    });
    
    console.log(`Category: ${category.name} (${category.code})`);
    
    for (const test of catData.tests) {
      // Check if test already exists
      const existingTest = await prisma.labTest.findUnique({ where: { code: test.code } });
      
      let labTest;
      if (existingTest) {
        labTest = await prisma.labTest.update({
          where: { code: test.code },
          data: {
            name: test.test_name,
            categoryId: category.id,
            sampleType: (test as any).sample || 'Blood',
            price: 0, // Manual entry required
            isActive: true
          }
        });
      } else {
        labTest = await prisma.labTest.create({
          data: {
            code: test.code,
            name: test.test_name,
            categoryId: category.id,
            sampleType: (test as any).sample || 'Blood',
            price: 0, // Manual entry required
            isActive: true
          }
        });
      }
      
      console.log(`  Test: ${labTest.code} - ${labTest.name}`);
      
      // Delete existing parameters for this test
      await prisma.labTestParameter.deleteMany({ where: { labTestId: labTest.id } });
      
      // DEBUG: Write to file
      try {
        const fs = require('fs');
        const debugInfo = `DEBUG ${labTest.code}: Range="${test.normal_reference_range}", hasGenderSpecific=${/\bM\s*[:<>]\b/.test(test.normal_reference_range) && /\bF\s*[:<>]\b/.test(test.normal_reference_range)}\n`;
        fs.appendFileSync('debug-output.txt', debugInfo);
        console.log(`    WROTE DEBUG for ${labTest.code}`);
      } catch (e) {
        console.log(`    DEBUG WRITE FAILED for ${labTest.code}: ${e}`);
      }
      
      if (hasGenderSpecific) {
        const parsed = parseGenderSpecificRange(rangeStr);
        console.log(`    Parsed: maleMin=${parsed.maleMin}, maleMax=${parsed.maleMax}, femaleMin=${parsed.femaleMin}, femaleMax=${parsed.femaleMax}`);
        
        // Male parameter
        if (parsed.maleMin !== null || parsed.maleMax !== null) {
          await prisma.labTestParameter.create({
            data: {
              labTestId: labTest.id,
              name: `${test.test_name} (Male)`,
              unit: test.unit || null,
              referenceRange: parsed.referenceRange,
              normalMin: parsed.maleMin,
              normalMax: parsed.maleMax,
              displayOrder: 1
            }
          });
        }
        
        // Female parameter
        if (parsed.femaleMin !== null || parsed.femaleMax !== null) {
          await prisma.labTestParameter.create({
            data: {
              labTestId: labTest.id,
              name: `${test.test_name} (Female)`,
              unit: test.unit || null,
              referenceRange: parsed.referenceRange,
              normalMin: parsed.femaleMin,
              normalMax: parsed.femaleMax,
              displayOrder: 2
            }
          });
        }
      } else {
        const parsed = parseRange(test.normal_reference_range);
        
        await prisma.labTestParameter.create({
          data: {
            labTestId: labTest.id,
            name: test.test_name,
            unit: test.unit || null,
            referenceRange: parsed.referenceRange,
            normalMin: parsed.min,
            normalMax: parsed.max,
            displayOrder: 1
          }
        });
      }
    }
  }
  
  console.log('Lab test seeding completed!');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });