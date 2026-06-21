function canonicalizePair(userAId, userBId) {
  return userAId < userBId
    ? { userLowId: userAId, userHighId: userBId }
    : { userLowId: userBId, userHighId: userAId };
}

module.exports = { canonicalizePair };
