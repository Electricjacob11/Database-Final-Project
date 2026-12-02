# Restaurant finder

* **Application name:** Restaurant finder
* **Language and driver:** Node.js with mongodb driver and dotenv
* **Deployment:** MongoDB atlas
* **Database:** sample_restaurants
* **Collections:** restaurants and neighborhoods.
* **Dataset source:** MongoDB Atlas Sample Dataset (sample_restaurants)

## Example JSON

```json
{
  _id: ObjectId('6b1054927e00f3b5839cb242'),
  restaurant_id: '32338266',
  name: 'Bob\'s bobbing',
  borough: 'Seattle',
  cuisine: 'Fish',
  address: {
    building: '8675',
    coord: [
      Double('122.3'),
      Double('47.5')
    ],
    street: 'Billiam Drive',
    zipcode: '98074'
  },
  grades: [
    {
      date: ISODate('2026-12-02T17:29:58.452Z'),
      grade: 'A',
      score: NumberInt('9')
    }
  ]
}
```

* **`_id`:** A unique identifier, automaitcally generated and used to update and delete this item/doccument
* **`restaurant_id`:** A custom identifier that came with sample_restaurants, unused in this code.
* **`name`, `borough`, `cuisine`:** Main attributes about the restaurant, displayed in tables.
* **`address`:** An object, designed to hold where the restaurant is located. Has the building number, street name, and zip code. It also holds co-ordinates, which are unused (it came with sample_restaurants).

## Setup

To install dependencies, paste the following in the terminal:

```bash
npm init -y
npm install mongodb dotenv
```

You also need to create a file called `.env` with the following in, with you credtials and cluster address:

```env
MONGODB_URI=mongodb+srv://<username>:<password>@<address>/?retryWrites=true&w=majority
DB_NAME=sample_restaurants
```

To run it, put `node index.js` in ther terminal.

## How Operations Work

* **Create:** Prompts for required fields (and optional/polygon fields depending on collection), validates input, constructs the document, calls `insertOne()`, and prints the new `_id`.
* **Read:** Prompts for a display limit (1–100, default 10), queries with `find({}).limit(limit).toArray()`, formats readable fields, and reports when no documents match.
* **Update:** Validates the target `_id` as an `ObjectId`, collects non-empty field updates, runs `updateOne({ _id }, { $set: updates })`, logs `matchedCount` and `modifiedCount`, and re-fetches the updated record. * **Delete:** Validates the target `_id` as an `ObjectId`, runs `deleteOne({ _id })`, logs `deletedCount`, and attempts to find the deleted object to confirm removal. * **Filtering:** Accepts runtime filter inputs (`name`, `borough`, and/or `cuisine` for `restaurants`; `name` for `neighborhoods`) and executes a MongoDB query directly via `collection.find(query)` using case-insensitive `$regex` expressions.
