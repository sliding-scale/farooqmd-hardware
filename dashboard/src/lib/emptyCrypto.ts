const cryptoStub = {
  randomBytes(_len: number): Uint8Array {
    throw new Error("Use Web Crypto.");
  },
};

export default cryptoStub;
