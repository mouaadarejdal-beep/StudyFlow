def string(limit=300):
    return {"type": "string", "minLength": 1, "maxLength": limit}


def array(item, low, high):
    return {
        "type": "array",
        "items": item,
        "minItems": low,
        "maxItems": high,
        "uniqueItems": True,
    }


def obj(**fields):
    return {
        "type": "object",
        "properties": fields,
        "required": list(fields),
        "additionalProperties": False,
    }


TEXT = obj(markdown=string(4400))
SCHEMAS = {
    "outline": obj(modules=array(string(100), 1, 5)),
    "module": obj(
        concepts=array(
            obj(
                title=string(100),
                objective=string(),
                minutes={"type": "integer", "minimum": 1, "maximum": 180},
                application=string(),
                prerequisites=array(string(100), 0, 3),
            ),
            1,
            4,
        )
    ),
    "question": obj(
        prompt=string(1200),
        options=array(string(250), 0, 5),
        expected=string(1000),
        rationale=string(800),
    ),
    "feedback": obj(
        accuracy={"enum": [0, 1, 2]},
        reasoning={"enum": [0, 1, 2]},
        feedback=string(900),
    ),
    "document": obj(summary=string(800), concepts=array(string(100), 1, 6)),
    **{
        k: TEXT
        for k in ("understand", "explore", "remember", "followup", "recommendation")
    },
}
