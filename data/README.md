# Persona data

`personas-india.jsonl` holds 10,000 rows from [NVIDIA Nemotron-Personas-India](https://huggingface.co/datasets/nvidia/Nemotron-Personas-India) (`en_IN` split), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The MIT licence does not cover this file.

**Changes made:** 100-row blocks were taken from random positions, then reduced to a random 10,000 adults. Some columns were renamed. Only demographic facts were kept; the written profiles, which include names, were left out. Rebuild it with `npm run build:personas`.

The people are synthetic. The data has no income, spending or smartphone-use fields.
