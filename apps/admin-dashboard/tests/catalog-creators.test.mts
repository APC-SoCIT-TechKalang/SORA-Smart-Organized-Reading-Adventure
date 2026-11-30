import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogCreatorIdentity, matchesVerifiedCreator } from '../../../shared/catalog-creators.ts';

test('only explicit production roles are ignored when comparing verified series creators',()=>{
  assert.equal(catalogCreatorIdentity('Story Creator, Person One (Translator), Person Two (Letterer)'),'story creator');
  assert.equal(matchesVerifiedCreator('Story Creator, Person One (Translator)','Story Creator'),true);
  assert.equal(matchesVerifiedCreator('Person One (Translator), Person Two (Letterer)','Story Creator'),true);
  for(const value of ['Other Creator','Person One (Story)','Person One (Unknown Role)','Other Creator & Person One (Translator)','Other Creator and Person One (Translator)','',','])
    assert.equal(matchesVerifiedCreator(value,'Story Creator'),false);
});
