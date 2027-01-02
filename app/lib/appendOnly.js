/** Mongoose plugin for history collections: entries can be added, never changed or deleted. */
export function appendOnly(schema) {
  const refuse = () => {
    throw new Error("History entries can not be changed or deleted");
  };
  schema.pre(
    ["updateOne", "updateMany", "replaceOne", "findOneAndUpdate", "findOneAndReplace", "findOneAndDelete", "deleteOne", "deleteMany"],
    refuse
  );
  schema.pre("save", function () {
    if (!this.isNew) refuse();
  });
}
