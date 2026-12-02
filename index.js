require("dotenv").config();
const readline = require("readline/promises");
const { MongoClient, ObjectId } = require("mongodb");

const uri = process.env.MONGODB_URI;
const dbName = process.env.DB_NAME || "sample_restaurants";

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

function escapeRegex(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseObjectId(idInput) {
    const trimmed = idInput.trim();
    if (!ObjectId.isValid(trimmed)) return null;
    return new ObjectId(trimmed);
}

function formatDoc(colName, doc) {
    if (colName === "neighborhoods") {
        const firstRingCount = Array.isArray(doc.geometry?.coordinates?.[0])
            ? doc.geometry.coordinates[0].length
            : 0;
        return {
            _id: doc._id.toString(),
            name: doc.name ?? "Unnamed",
            geometryType: doc.geometry?.type ?? "N/A",
            ringPoints: firstRingCount,
        };
    }

    const streetLine = [doc.address?.building, doc.address?.street]
        .filter(Boolean)
        .join(" ");

    return {
        _id: doc._id.toString(),
        restaurant_id: doc.restaurant_id ?? "N/A",
        name: doc.name ?? "Unnamed",
        borough: doc.borough ?? "N/A",
        cuisine: doc.cuisine ?? "N/A",
        address: streetLine || "N/A",
        zipcode: doc.address?.zipcode ?? "N/A",
    };
}

function checkPolygonCoords(raw) {
    // Expected format: lon1,lat1; lon2,lat2; lon3,lat3 (auto-closes ring if needed)
    const pairs = raw
        .split(";")
        .map((p) => p.trim())
        .filter(Boolean)
        .map((pair) => pair.split(",").map((n) => Number.parseFloat(n.trim())));

    if (
        pairs.length < 3 ||
        pairs.some(([lon, lat]) => !Number.isFinite(lon) || !Number.isFinite(lat))
    ) {
        return null;
    }

    const [firstLon, firstLat] = pairs[0];
    const [lastLon, lastLat] = pairs[pairs.length - 1];
    if (firstLon !== lastLon || firstLat !== lastLat) {
        pairs.push([firstLon, firstLat]);
    }

    return [pairs];
}

async function createDoc(colName, collection) {
    if (colName === "neighborhoods") {
        const name = (await rl.question("Neighborhood name: ")).trim();
        const coordsRaw = (
            await rl.question(
                "Building vertices (lon,lat separated by ';', min 3, e.g. 10.10,10.10; 10.10,40.70; 10.10,40.71): "
            )
        ).trim();

        const coordinates = checkPolygonCoords(coordsRaw);
        if (!name || !coordinates) {
            console.log("Validation error: valid name and at least 3 lon,lat points are required.");
            return;
        }

        const res = await collection.insertOne({
            name,
            geometry: { type: "Polygon", coordinates },
        });
        console.log(`Inserted neighborhood with _id: ${res.insertedId}`);
        return;
    }

    const name = (await rl.question("Restaurant name: ")).trim();
    const borough = (await rl.question("Borough: ")).trim();
    const cuisine = (await rl.question("Cuisine: ")).trim();
    const building = (await rl.question("Building number (optional): ")).trim();
    const street = (await rl.question("Street (optional): ")).trim();
    const zipcode = (await rl.question("Zipcode (optional): ")).trim();
    const coordRaw = (
        await rl.question("Coordinates lon,lat (optional, e.g. 10.98,76.69): ")
    ).trim();

    if (!name || !borough || !cuisine) {
        console.log("Validation error: name, borough, and cuisine are required.");
        return;
    }

    const coord = parseCoord(coordRaw);
    if (coord === null) {
        console.log(
            "Validation error: coordinates must be 'longitude,latitude' (lon -180..180, lat -90..90) or blank."
        );
        return;
    }

    const res = await collection.insertOne({
        restaurant_id: generateEightDigitId(),
        name,
        borough,
        cuisine,
        address: {
            building,
            coord,
            street,
            zipcode,
        },
        grades: [],
    });
    console.log(`Inserted restaurant with _id: ${res.insertedId}`);
}

function generateEightDigitId() {
  const timePart = String(Date.now()).slice(-6);
  const randPart = String(Math.floor(Math.random() * 100)).padStart(2, "0");
  return `${timePart}${randPart}`;
}

function parseCoord(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return [];

    const parts = trimmed.split(",").map((n) => Number(n.trim()));
    if (
        parts.length !== 2 ||
        !Number.isFinite(parts[0]) ||
        !Number.isFinite(parts[1]) ||
        parts[0] < -180 ||
        parts[0] > 180 ||
        parts[1] < -90 ||
        parts[1] > 90
    ) {
        return null;
    }

    return [parts[0], parts[1]];
}

async function readDocs(colName, collection) {
    const limitRaw = (await rl.question("How many documents to display? (default 10): ")).trim();
    const limit = limitRaw === "" ? 10 : Number.parseInt(limitRaw, 10);

    if (!Number.isInteger(limit) || limit <= 0 || limit > 500) {
        console.log("Validation error: enter a whole number between 1 and 500.");
        return;
    }

    const docs = await collection.find({}).limit(limit).toArray();
    if (docs.length === 0) {
        console.log(`No documents found in ${colName}.`);
        return;
    }

    console.table(docs.map((d) => formatDoc(colName, d)));
}

async function filterDocs(colName, collection) {
    const query = {};

    if (colName === "neighborhoods") {
        const nameFilter = (await rl.question("Filter neighborhood name contains: ")).trim();
        if (!nameFilter) {
            console.log("Validation error: enter a name filter.");
            return;
        }
        query.name = { $regex: escapeRegex(nameFilter), $options: "i" };
    } else {
        console.log("Filtering by name, borough, and cuisine. Leave blank to skip a filter.");
        const name = (await rl.question("Name contains: ")).trim();
        const borough = (await rl.question("Borough: ")).trim();
        const cuisine = (await rl.question("Cuisine: ")).trim();

        if (!name && !borough && !cuisine) {
            console.log("Validation error: provide name, borough, or cuisine.");
            return;
        }
        if (name) query.name = { $regex: escapeRegex(name), $options: "i" };
        if (borough) query.borough = { $regex: `^${escapeRegex(borough)}$`, $options: "i" };
        if (cuisine) query.cuisine = { $regex: `^${escapeRegex(cuisine)}$`, $options: "i" };
    }

    const docs = await collection.find(query).limit(20).toArray();
    if (docs.length === 0) {
        console.log("No matching documents found.");
        return;
    }

    console.table(docs.map((d) => formatDoc(colName, d)));
}

async function updateDoc(colName, collection) {
    const idInput = await rl.question("Enter document _id to update: ");
    const objectId = parseObjectId(idInput);
    if (!objectId) {
        console.log("Validation error: invalid ObjectId format.");
        return;
    }

    const updates = {};
    if (colName === "neighborhoods") {
        const newName = (await rl.question("New neighborhood name: ")).trim();
        if (!newName) {
            console.log("Validation error: new name cannot be empty.");
            return;
        }
        updates.name = newName;
    } else {
        const newCuisine = (await rl.question("New cuisine (leave blank to skip): ")).trim();
        const newBorough = (await rl.question("New borough (leave blank to skip): ")).trim();
        const newBuilding = (await rl.question("New building number (leave blank to skip): ")).trim();
        const newStreet = (await rl.question("New street (leave blank to skip): ")).trim();
        const newZipcode = (await rl.question("New zipcode (leave blank to skip): ")).trim();
        const newCoordRaw = (
            await rl.question("New coordinates lon,lat (leave blank to skip, e.g. -73.98,40.75): ")
        ).trim();

        if (newCuisine) updates.cuisine = newCuisine;
        if (newBorough) updates.borough = newBorough;
        if (newBuilding) updates["address.building"] = newBuilding;
        if (newStreet) updates["address.street"] = newStreet;
        if (newZipcode) updates["address.zipcode"] = newZipcode;

        if (newCoordRaw) {
            const coord = parseCoord(newCoordRaw);
            if (!coord || coord.length === 0) {
                console.log(
                    "Validation error: coordinates must be 'longitude,latitude' (lon -180..180, lat -90..90)."
                );
                return;
            }
            updates["address.coord"] = coord;
        }

        if (Object.keys(updates).length === 0) {
            console.log("Validation error: provide at least one field to update.");
            return;
        }
    }

    const res = await collection.updateOne({ _id: objectId }, { $set: updates });
    console.log(`Matched: ${res.matchedCount}, Modified: ${res.modifiedCount}`);

    if (res.matchedCount === 0) {
        console.log("No document found with that _id.");
        return;
    }

    const updated = await collection.findOne({ _id: objectId });
    console.table([formatDoc(colName, updated)]);
}

async function deleteDoc(collection) {
    const idInput = await rl.question("Enter document _id to delete: ");
    const objectId = parseObjectId(idInput);
    if (!objectId) {
        console.log("Validation error: invalid ObjectId format.");
        console.log("Please use Filter to find the document and copy its _id.");
        return;
    }

    const res = await collection.deleteOne({ _id: objectId });
    console.log(`Deleted count: ${res.deletedCount}`);

    if (res.deletedCount === 0) {
        console.log("No document found with that _id.");
        return;
    }

    const check = await collection.findOne({ _id: objectId });
    console.log(check ? "Document still exists." : "Confirmed: document is removed.");
}

async function addGradeToRestaurant(colName, collection) {
    if (colName !== "restaurants") {
        console.log("Grades can only be added to documents in the 'restaurants' collection.");
        return;
    }

    const idInput = await rl.question("Enter restaurant _id to add a grade: ");
    const objectId = parseObjectId(idInput);
    if (!objectId) {
        console.log("Validation error: invalid ObjectId format.");
        return;
    }

    const grade = (await rl.question("Grade (e.g., A, B, C): ")).trim().toUpperCase();
    const scoreRaw = (await rl.question("Score (whole number, e.g., 5): ")).trim();
    const score = Number.parseInt(scoreRaw, 10);

    if (!grade || !Number.isInteger(score) || score < 0) {
        console.log("Validation error: provide a non-empty grade and a non-negative whole number score.");
        return;
    }

    const newGrade = {
        date: new Date(),
        grade,
        score,
    };

    const result = await collection.updateOne(
        { _id: objectId },
        { $push: { grades: newGrade } }
    );

    console.log(`Matched: ${result.matchedCount}, Modified: ${result.modifiedCount}`);

    if (result.matchedCount === 0) {
        console.log("No restaurant found with that _id.");
        return;
    }

    const updated = await collection.findOne({ _id: objectId });
    console.log("Updated grades:", updated.grades);
}

function formatGrades(grades) {
    if (!Array.isArray(grades) || grades.length === 0) {
        return "No grades recorded.";
    }

    return grades.map((g, index) => {
        const dateStr = g.date
            ? new Date(g.date).toISOString().split("T")[0]
            : "N/A";
        return {
            "#": index + 1,
            date: dateStr,
            grade: g.grade ?? "N/A",
            score: g.score ?? "N/A",
        };
    });
}

async function viewRestaurantGrades(colName, collection) {
    if (colName !== "restaurants") {
        console.log("Grades are only available for the 'restaurants' collection.");
        return;
    }

    const idInput = await rl.question("Enter restaurant _id to view grades: ");
    const objectId = parseObjectId(idInput);
    if (!objectId) {
        console.log("Validation error: invalid ObjectId format.");
        return;
    }

    const doc = await collection.findOne(
        { _id: objectId },
        { projection: { name: 1, borough: 1, grades: 1 } }
    );

    if (!doc) {
        console.log("No restaurant found with that _id.");
        return;
    }

    console.log(`\nGrades for ${doc.name ?? "Unnamed"} (${doc.borough ?? "N/A"}):`);
    const formatted = formatGrades(doc.grades);
    if (typeof formatted === "string") {
        console.log(formatted);
    } else {
        console.table(formatted);
    }
}

async function chooseCollection(db) {
    console.log("\nSelect collection:");
    console.log("1. restaurants");
    console.log("2. neighborhoods");
    const pick = (await rl.question("Choose 1 or 2: ")).trim();
    const colName = pick === "2" ? "neighborhoods" : "restaurants";
    return { colName, collection: db.collection(colName) };
}

async function main() {
    if (!uri) {
        console.error("Missing MONGODB_URI in .env");
        process.exit(1);
    }

    const client = new MongoClient(uri);

    try {
        await client.connect();
        await client.db("admin").command({ ping: 1 });
        const db = client.db(dbName);
        console.log(`Connected to ${dbName}.`);

        let { colName, collection } = await chooseCollection(db);

        let running = true;
        while (running) {
            console.log(`\n=== Restaurant finder ${colName} Menu ===`);
            console.log("1. Create");
            console.log("2. Read");
            console.log("3. Filter");
            console.log("4. Update");
            console.log("5. Delete");
            console.log("6. Switch collection (restaurants / neighborhoods)");
            console.log("7. Add grade to restaurant (only for restaurants, will reject if in neighborhoods)");
            console.log("8. View restaurant grades (only for restaurants, will reject if in neighborhoods)");
            console.log("9. Exit");

            const choice = (await rl.question("Choose (1-9): ")).trim();

            try {
                switch (choice) {
                    case "1":
                        await createDoc(colName, collection);
                        break;
                    case "2":
                        await readDocs(colName, collection);
                        break;
                    case "3":
                        await filterDocs(colName, collection);
                        break;
                    case "4":
                        await updateDoc(colName, collection);
                        break;
                    case "5":
                        await deleteDoc(collection);
                        break;
                    case "6":
                        ({ colName, collection } = await chooseCollection(db));
                        break;
                    case "7":
                        await addGradeToRestaurant(colName, collection);
                        break;
                    case "8":
                        await viewRestaurantGrades(colName, collection);
                        break;
                    case "9":
                        running = false;
                        break;
                    default:
                        console.log("Invalid choice. Enter 1-7.");
                }
            } catch (err) {
                console.error(`Operation error: ${err.message}`);
            }
        }
    } catch (err) {
        console.error(`Connection error: ${err.message}`);
    } finally {
        rl.close();
        await client.close();
        console.log("Connection closed.");
    }
}

main();